import { useSyncExternalStore } from "react";
import axios from "axios";
import { get, set } from "idb-keyval";
import { MalformedSyncResponseError } from "../services/apiHelpers";
import { createNutritionEntry } from "../services/nutrition.service";
import { quickLogMeal } from "../services/mealTemplate.service";
import { subscribeToAppLifecycle } from "../services/nativeApp.service";
import { generateClientRequestId } from "../utils/mealTemplates";
import {
  COMPLETED_OUTBOX_RETENTION_MS,
  MAX_COMPLETED_OUTBOX_RECORDS,
  NUTRITION_OUTBOX_SCHEMA_VERSION,
  type CreateEntryOutboxItem,
  type NutritionOutboxCreateEntryPayload,
  type NutritionOutboxQuickLogPayload,
  type NutritionOutboxRecord,
  type NutritionOutboxSnapshot,
  type NutritionOutboxStatus,
  type OutboxConflictDetail,
  type QuickLogOutboxItem,
} from "../types/nutritionOutbox.types";
import type { MealCategory } from "../types/mealTemplate.types";

const OUTBOX_KEY_PREFIX = "bodyforge:nutrition-outbox:v1:";
const WEB_LOCK_NAME = "bodyforge-nutrition-sync-lock";
const LEASE_MS = 30_000;
const BASE_BACKOFF_MS = 2_000;
const MAX_BACKOFF_MS = 5 * 60 * 1000;
const MIN_RETRY_AFTER_MS = 1_000;
const MAX_RETRY_AFTER_MS = 15 * 60 * 1000;

const VALID_STATUSES = new Set<NutritionOutboxStatus>([
  "queued",
  "syncing",
  "retry_wait",
  "needs_review",
  "synced",
]);

const TAB_OWNER_ID = generateClientRequestId();

type Listener = () => void;

const listeners = new Set<Listener>();
let currentUserId: string | null = null;
let canSync = false;
let isSyncing = false;
let authRequired = false;
let records: NutritionOutboxRecord[] = [];
let sessionEpoch = 0;
let inFlightFlush: { epoch: number; promise: Promise<void> } | null = null;
let activeFlushAbortController: AbortController | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let onSyncedCallback: ((dates: string[]) => void) | null = null;
let randomFn: () => number = () => Math.random();
let lifecycleMountCount = 0;
let lifecycleCleanup: (() => void) | null = null;
const outboxWriteChains = new Map<string, Promise<void>>();

/**
 * Serializes all read-modify-write IndexedDB mutations per user so concurrent
 * enqueue, lease acquisition, flush completion, retry, conflict resolution,
 * and discard operations can never overwrite each other.
 */
function withOutboxWriteLock<T>(userId: string, fn: () => Promise<T>): Promise<T> {
  const prev = outboxWriteChains.get(userId) ?? Promise.resolve();
  const next = prev.then(fn, fn);
  const settled = next.then(
    () => undefined,
    () => undefined
  );
  outboxWriteChains.set(userId, settled);
  return next.finally(() => {
    if (outboxWriteChains.get(userId) === settled) {
      outboxWriteChains.delete(userId);
    }
  });
}

let cachedSnapshot: NutritionOutboxSnapshot = {
  userId: null,
  canSync: false,
  isSyncing: false,
  authRequired: false,
  records: [],
  pendingCount: 0,
  retryWaitCount: 0,
  needsReviewCount: 0,
};

export function getNutritionOutboxKey(userId: string): string {
  return `${OUTBOX_KEY_PREFIX}${userId}`;
}

function getLocalTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

function isNavigatorOnline(): boolean {
  if (typeof navigator === "undefined" || typeof navigator.onLine !== "boolean") {
    return true;
  }
  return navigator.onLine;
}

function rebuildSnapshot(): void {
  let pendingCount = 0;
  let retryWaitCount = 0;
  let needsReviewCount = 0;

  for (const r of records) {
    if (r.status === "queued" || r.status === "syncing") {
      pendingCount += 1;
    } else if (r.status === "retry_wait") {
      pendingCount += 1;
      retryWaitCount += 1;
    } else if (r.status === "needs_review") {
      needsReviewCount += 1;
    }
  }

  cachedSnapshot = {
    userId: currentUserId,
    canSync,
    isSyncing,
    authRequired,
    records,
    pendingCount,
    retryWaitCount,
    needsReviewCount,
  };
}

function notify(): void {
  rebuildSnapshot();
  for (const listener of listeners) {
    listener();
  }
}

function isValidRecord(raw: unknown, expectedUserId: string): raw is NutritionOutboxRecord {
  if (!raw || typeof raw !== "object") return false;
  const r = raw as Partial<NutritionOutboxRecord>;
  if (r.schemaVersion !== NUTRITION_OUTBOX_SCHEMA_VERSION) return false;
  if (r.userId !== expectedUserId) return false;
  if (typeof r.id !== "string" || !r.id) return false;
  if (typeof r.clientRequestId !== "string" || r.clientRequestId.length < 8) return false;
  if (typeof r.createdAt !== "number" || !Number.isFinite(r.createdAt)) return false;
  if (typeof r.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(r.date)) return false;
  if (!r.status || !VALID_STATUSES.has(r.status)) return false;
  if (r.operation === "create_entry") {
    const item = (r.payload as NutritionOutboxCreateEntryPayload | undefined)?.item;
    return Boolean(
      item &&
        typeof item.foodName === "string" &&
        typeof item.quantity === "number" &&
        typeof item.unit === "string"
    );
  }
  if (r.operation === "quick_log_meal") {
    const p = r.payload as NutritionOutboxQuickLogPayload | undefined;
    return Boolean(p && Array.isArray(p.items) && p.items.length > 0);
  }
  return false;
}

function sortRecordsFifo(list: NutritionOutboxRecord[]): NutritionOutboxRecord[] {
  return [...list].sort((a, b) => {
    if (a.createdAt !== b.createdAt) return a.createdAt - b.createdAt;
    return a.id.localeCompare(b.id);
  });
}

function pruneCompletedRecords(
  list: NutritionOutboxRecord[],
  now: number
): NutritionOutboxRecord[] {
  const active: NutritionOutboxRecord[] = [];
  const completed: NutritionOutboxRecord[] = [];

  for (const record of list) {
    if (record.status === "synced") {
      const syncedAt = record.syncedAt ?? record.createdAt;
      if (now - syncedAt <= COMPLETED_OUTBOX_RETENTION_MS) {
        completed.push(record);
      }
    } else {
      // Never auto-delete queued, syncing, retry_wait, or needs_review records.
      active.push(record);
    }
  }

  completed.sort((a, b) => (b.syncedAt ?? b.createdAt) - (a.syncedAt ?? a.createdAt));
  const keptCompleted = completed.slice(0, MAX_COMPLETED_OUTBOX_RECORDS);
  return sortRecordsFifo([...active, ...keptCompleted]);
}

async function readUserOutboxFromDb(userId: string): Promise<NutritionOutboxRecord[]> {
  try {
    const raw = await get(getNutritionOutboxKey(userId));
    if (!raw || typeof raw !== "object") return [];
    const obj = raw as { version?: number; userId?: string; records?: unknown };
    if (
      obj.version !== NUTRITION_OUTBOX_SCHEMA_VERSION ||
      obj.userId !== userId ||
      !Array.isArray(obj.records)
    ) {
      return [];
    }
    const valid = obj.records.filter((item): item is NutritionOutboxRecord =>
      isValidRecord(item, userId)
    );
    return sortRecordsFifo(valid);
  } catch {
    return [];
  }
}

async function writeUserOutboxToDb(
  userId: string,
  nextRecords: NutritionOutboxRecord[]
): Promise<void> {
  await set(getNutritionOutboxKey(userId), {
    version: NUTRITION_OUTBOX_SCHEMA_VERSION,
    userId,
    records: nextRecords,
  });
}

function recoverStaleLeases(
  list: NutritionOutboxRecord[],
  now: number
): { records: NutritionOutboxRecord[]; changed: boolean } {
  let changed = false;
  const next = list.map((record) => {
    if (
      record.status === "syncing" &&
      (record.leaseExpiresAt === null || record.leaseExpiresAt <= now)
    ) {
      changed = true;
      return {
        ...record,
        status: "queued" as const,
        leaseOwner: null,
        leaseToken: null,
        leaseExpiresAt: null,
      };
    }
    return record;
  });
  return { records: next, changed };
}

function ownsClaim(record: NutritionOutboxRecord, claimed: NutritionOutboxRecord): boolean {
  if (record.id !== claimed.id) return false;
  if (record.status === "synced") return false;
  if (record.leaseOwner !== TAB_OWNER_ID) return false;
  if (claimed.leaseToken !== undefined && claimed.leaseToken !== null) {
    return record.leaseToken === claimed.leaseToken;
  }
  return true;
}

function clearRetryTimer(): void {
  if (retryTimer !== null) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
}

function scheduleNextRetryTimer(): void {
  clearRetryTimer();
  if (!currentUserId || !canSync || authRequired || !isNavigatorOnline()) {
    return;
  }
  const now = Date.now();
  let earliest: number | null = null;
  for (const r of records) {
    if (r.status === "retry_wait" && typeof r.nextRetryAt === "number") {
      if (earliest === null || r.nextRetryAt < earliest) {
        earliest = r.nextRetryAt;
      }
    }
  }
  if (earliest === null) return;
  const delay = Math.max(0, earliest - now);
  retryTimer = setTimeout(() => {
    retryTimer = null;
    void flushNutritionOutbox();
  }, delay);
}

function computeBackoffMs(attemptCount: number): number {
  const exp = Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * Math.pow(2, Math.max(0, attemptCount - 1)));
  const jitterMultiplier = 0.8 + randomFn() * 0.4; // bounded [0.8, 1.2]
  return Math.min(MAX_BACKOFF_MS, Math.round(exp * jitterMultiplier));
}

function parseRetryAfterMs(headerValue: unknown): number | null {
  if (typeof headerValue !== "string" && typeof headerValue !== "number") {
    return null;
  }
  const raw = String(headerValue).trim();
  if (!raw) return null;
  const asSeconds = Number(raw);
  if (Number.isFinite(asSeconds) && asSeconds >= 0) {
    return Math.min(MAX_RETRY_AFTER_MS, Math.max(MIN_RETRY_AFTER_MS, Math.round(asSeconds * 1000)));
  }
  const parsedDate = Date.parse(raw);
  if (!Number.isNaN(parsedDate)) {
    const delta = parsedDate - Date.now();
    return Math.min(MAX_RETRY_AFTER_MS, Math.max(MIN_RETRY_AFTER_MS, delta));
  }
  return null;
}

interface HttpErrorLike {
  code?: string;
  message?: string;
  response?: {
    status?: number;
    headers?: Record<string, unknown>;
    data?: {
      code?: string;
      message?: string;
      details?: {
        conflicts?: OutboxConflictDetail[];
      };
    };
  };
}

function getHeaderCaseInsensitive(
  headers: Record<string, unknown> | undefined,
  name: string
): unknown {
  if (!headers) return undefined;
  const target = name.toLowerCase();
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === target) {
      return headers[key];
    }
  }
  return undefined;
}

export function isTransientNutritionNetworkError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const err = error as HttpErrorLike;
  if (!err.response) {
    return true;
  }
  const status = err.response.status;
  return status === 408 || status === 429 || (typeof status === "number" && status >= 500);
}

type FailureClassification =
  | { kind: "auth_required" }
  | { kind: "retry"; delayMs: number; code: string; message: string }
  | {
      kind: "needs_review";
      code: string;
      message: string;
      conflicts: OutboxConflictDetail[];
    };

function buildFallbackConflicts(
  record: NutritionOutboxRecord,
  code: string,
  message: string
): OutboxConflictDetail[] {
  const reason: OutboxConflictDetail["reason"] =
    code === "FOOD_NOT_AVAILABLE"
      ? "unavailable_food"
      : code === "FOOD_CATALOG_CHANGED"
        ? "catalog_changed"
        : code === "INVALID_QUANTITY_OR_UNIT"
          ? "incompatible_unit"
          : "invalid_request";

  if (record.operation === "create_entry") {
    return [
      {
        itemIndex: 0,
        foodId: record.payload.item.foodId ?? null,
        foodName: record.payload.item.foodName,
        reason,
        message,
        expectedSnapshot: record.payload.item.catalogSnapshot ?? null,
        currentFood: null,
      },
    ];
  }

  return record.payload.items.map((item, idx) => ({
    itemIndex: idx,
    foodId: item.foodId ?? null,
    foodName: item.foodName,
    reason,
    message,
    expectedSnapshot: item.catalogSnapshot ?? null,
    currentFood: null,
  }));
}

function isAbortError(error: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  if (axios.isCancel(error)) return true;
  if (!error || typeof error !== "object") return false;
  const candidate = error as { code?: unknown; name?: unknown };
  return candidate.code === "ERR_CANCELED" || candidate.name === "AbortError";
}

function classifySyncError(
  error: unknown,
  record: NutritionOutboxRecord,
  nextAttemptCount: number
): FailureClassification {
  if (error instanceof MalformedSyncResponseError) {
    return {
      kind: "needs_review",
      code: error.code,
      message: error.message,
      conflicts: buildFallbackConflicts(record, error.code, error.message),
    };
  }

  const err = (error ?? {}) as HttpErrorLike;
  const status = err.response?.status;
  const data = err.response?.data;
  const serverCode = typeof data?.code === "string" ? data.code : undefined;
  const serverMessage =
    typeof data?.message === "string" && data.message.trim()
      ? data.message
      : typeof err.message === "string" && err.message.trim()
        ? err.message
        : "Synchronization failed.";

  if (status === 401) {
    return { kind: "auth_required" };
  }

  if (!err.response || status === 408 || (typeof status === "number" && status >= 500)) {
    return {
      kind: "retry",
      delayMs: computeBackoffMs(nextAttemptCount),
      code: serverCode || err.code || (status ? `HTTP_${status}` : "NETWORK_ERROR"),
      message: !err.response
        ? "No connection. Retry scheduled automatically."
        : serverMessage,
    };
  }

  if (status === 429) {
    const retryAfter = parseRetryAfterMs(
      getHeaderCaseInsensitive(err.response?.headers, "retry-after")
    );
    return {
      kind: "retry",
      delayMs: retryAfter ?? computeBackoffMs(nextAttemptCount),
      code: serverCode || "RATE_LIMITED",
      message: serverMessage,
    };
  }

  if (status === 409 && serverCode === "IDEMPOTENCY_REQUEST_IN_PROGRESS") {
    return {
      kind: "retry",
      delayMs: 5_000,
      code: serverCode,
      message: serverMessage,
    };
  }

  const conflicts =
    Array.isArray(data?.details?.conflicts) && data.details.conflicts.length > 0
      ? data.details.conflicts
      : buildFallbackConflicts(record, serverCode || `HTTP_${status ?? "ERROR"}`, serverMessage);

  return {
    kind: "needs_review",
    code: serverCode || `HTTP_${status ?? "ERROR"}`,
    message: serverMessage,
    conflicts,
  };
}

export function getNutritionOutboxSnapshot(): NutritionOutboxSnapshot {
  return cachedSnapshot;
}

export function subscribeNutritionOutbox(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useNutritionOutbox(): NutritionOutboxSnapshot {
  return useSyncExternalStore(
    subscribeNutritionOutbox,
    getNutritionOutboxSnapshot,
    getNutritionOutboxSnapshot
  );
}

export function setOnNutritionSyncedCallback(cb: ((dates: string[]) => void) | null): void {
  onSyncedCallback = cb;
}

/**
 * Synchronously invalidates the active sync epoch, pauses dispatch, aborts any
 * in-flight outbox HTTP request, clears in-memory state (preserving durable IDB
 * queues), and awaits settlement so callers can safely swap JWT credentials.
 */
export async function prepareNutritionOutboxAccountTransition(): Promise<void> {
  sessionEpoch += 1;
  clearRetryTimer();
  const abortToCancel = activeFlushAbortController;
  activeFlushAbortController = null;
  const pendingFlush = inFlightFlush?.promise ?? null;

  currentUserId = null;
  canSync = false;
  isSyncing = false;
  authRequired = false;
  records = [];
  notify();

  abortToCancel?.abort();
  if (pendingFlush) {
    await pendingFlush.catch(() => undefined);
  }
}

export async function setNutritionSyncUserId(
  userId: string | null,
  options: { canSync?: boolean; authRequired?: boolean } = {}
): Promise<void> {
  const nextAuthRequired = Boolean(userId && options.authRequired);
  const nextCanSync = Boolean(userId && (options.canSync ?? true));
  const sameUser = currentUserId === userId;
  sessionEpoch += 1;
  const epoch = sessionEpoch;

  clearRetryTimer();

  if (!userId || !sameUser || !nextCanSync || nextAuthRequired) {
    const abortToCancel = activeFlushAbortController;
    activeFlushAbortController = null;
    abortToCancel?.abort();
  }

  if (!userId) {
    // Pause and clear in-memory view only; NEVER delete the user's durable IDB outbox.
    currentUserId = null;
    canSync = false;
    isSyncing = false;
    authRequired = false;
    records = [];
    notify();
    return;
  }

  currentUserId = userId;
  canSync = nextCanSync;
  if (nextAuthRequired) {
    authRequired = true;
  } else if (nextCanSync) {
    authRequired = false;
  }
  if (!sameUser) {
    isSyncing = false;
    records = [];
    notify();
  }

  const pruned = await withOutboxWriteLock(userId, async () => {
    const loaded = await readUserOutboxFromDb(userId);
    const now = Date.now();
    const recovered = recoverStaleLeases(loaded, now);
    const nextPruned = pruneCompletedRecords(recovered.records, now);
    if (recovered.changed || nextPruned.length !== loaded.length) {
      await writeUserOutboxToDb(userId, nextPruned).catch(() => undefined);
    }
    return nextPruned;
  });
  if (epoch !== sessionEpoch) return;

  records = pruned;
  notify();

  if (canSync && !authRequired && isNavigatorOnline()) {
    void flushNutritionOutbox();
  } else {
    scheduleNextRetryTimer();
  }
}

async function persistRecordMutation(
  userId: string,
  updater: (current: NutritionOutboxRecord[]) => NutritionOutboxRecord[]
): Promise<NutritionOutboxRecord[]> {
  return withOutboxWriteLock(userId, async () => {
    const latest = await readUserOutboxFromDb(userId);
    const next = sortRecordsFifo(updater(latest));
    await writeUserOutboxToDb(userId, next);
    if (currentUserId === userId) {
      records = next;
      notify();
    }
    return next;
  });
}

async function claimNextOutboxRecord(params: {
  userId: string;
  attemptedThisPass: Set<string>;
}): Promise<{ leased: NutritionOutboxRecord | null; snapshot: NutritionOutboxRecord[] }> {
  return withOutboxWriteLock(params.userId, async () => {
    const now = Date.now();
    const currentList = recoverStaleLeases(
      await readUserOutboxFromDb(params.userId),
      now
    ).records;
    const nextItem = currentList.find((item) => {
      if (params.attemptedThisPass.has(item.id)) return false;
      if (item.status === "queued") return true;
      if (item.status === "retry_wait") {
        // Retry deadlines are strictly enforced for automatic, reconnect, and manual flushes alike.
        return (item.nextRetryAt ?? 0) <= now;
      }
      return false;
    });

    if (!nextItem) {
      return { leased: null, snapshot: currentList };
    }

    const attemptTime = Date.now();
    const leasedRecord: NutritionOutboxRecord = {
      ...nextItem,
      status: "syncing",
      lastAttemptAt: attemptTime,
      leaseOwner: TAB_OWNER_ID,
      leaseToken: generateClientRequestId(),
      leaseExpiresAt: attemptTime + LEASE_MS,
    };

    const next = sortRecordsFifo(
      currentList.map((r) => (r.id === nextItem.id ? leasedRecord : r))
    );
    await writeUserOutboxToDb(params.userId, next);
    if (currentUserId === params.userId) {
      records = next;
      notify();
    }
    return { leased: leasedRecord, snapshot: next };
  });
}

function applyInitialRetryScheduling(
  baseRecord: NutritionOutboxRecord,
  options: { initialError?: unknown; deferUntil?: number }
): { record: NutritionOutboxRecord; requiresAuthPause: boolean } {
  const now = Date.now();
  if (
    options.deferUntil !== undefined &&
    Number.isFinite(options.deferUntil) &&
    options.deferUntil > now
  ) {
    return {
      record: {
        ...baseRecord,
        status: "retry_wait",
        attemptCount: 1,
        lastAttemptAt: now,
        nextRetryAt: options.deferUntil,
        lastErrorCode: "RETRY_DEFERRED",
        lastErrorMessage: "Retry scheduled automatically.",
      },
      requiresAuthPause: false,
    };
  }

  if (options.initialError !== undefined) {
    const classification = classifySyncError(options.initialError, baseRecord, 1);
    if (classification.kind === "auth_required") {
      return {
        record: {
          ...baseRecord,
          status: "queued",
          lastErrorCode: "AUTH_REQUIRED",
          lastErrorMessage: "Sign in again to sync pending nutrition entries.",
        },
        requiresAuthPause: true,
      };
    }
    if (classification.kind === "retry") {
      return {
        record: {
          ...baseRecord,
          status: "retry_wait",
          attemptCount: 1,
          lastAttemptAt: now,
          nextRetryAt: now + classification.delayMs,
          lastErrorCode: classification.code,
          lastErrorMessage: classification.message,
        },
        requiresAuthPause: false,
      };
    }
    return {
      record: {
        ...baseRecord,
        status: "needs_review",
        attemptCount: 1,
        lastAttemptAt: now,
        nextRetryAt: null,
        lastErrorCode: classification.code,
        lastErrorMessage: classification.message,
        conflicts: classification.conflicts,
      },
      requiresAuthPause: false,
    };
  }

  return { record: baseRecord, requiresAuthPause: false };
}

export async function enqueueCreateNutritionEntry(input: {
  userId?: string;
  date: string;
  item: CreateEntryOutboxItem;
  clientRequestId?: string;
  timezone?: string;
  initialError?: unknown;
  deferUntil?: number;
}): Promise<NutritionOutboxRecord> {
  const targetUserId = input.userId ?? currentUserId;
  if (!targetUserId) {
    throw new Error("Sign in required before saving nutrition entries.");
  }
  if (currentUserId && input.userId && input.userId !== currentUserId) {
    throw new Error("Cannot enqueue nutrition entry for a different account.");
  }

  const baseRecord: NutritionOutboxRecord = {
    id: generateClientRequestId(),
    userId: targetUserId,
    schemaVersion: NUTRITION_OUTBOX_SCHEMA_VERSION,
    operation: "create_entry",
    clientRequestId: input.clientRequestId || generateClientRequestId(),
    createdAt: Date.now(),
    date: input.date,
    timezone: input.timezone || getLocalTimezone(),
    status: "queued",
    attemptCount: 0,
    lastAttemptAt: null,
    nextRetryAt: null,
    leaseOwner: null,
    leaseToken: null,
    leaseExpiresAt: null,
    lastErrorCode: null,
    lastErrorMessage: null,
    conflicts: [],
    syncedAt: null,
    serverMealGroupId: null,
    serverEntryIds: [],
    payload: {
      item: input.item,
    },
  };

  const { record, requiresAuthPause } = applyInitialRetryScheduling(baseRecord, input);

  // Durably persist to IndexedDB BEFORE returning success to the caller.
  await persistRecordMutation(targetUserId, (current) => [...current, record]);

  if (requiresAuthPause && currentUserId === targetUserId) {
    authRequired = true;
    notify();
  } else if (
    record.status === "queued" &&
    currentUserId === targetUserId &&
    canSync &&
    !authRequired &&
    isNavigatorOnline()
  ) {
    void flushNutritionOutbox();
  } else if (record.status === "retry_wait" && currentUserId === targetUserId) {
    scheduleNextRetryTimer();
  }

  return record;
}

export async function enqueueQuickLogMeal(input: {
  userId?: string;
  date: string;
  label: string;
  mealCategory?: MealCategory;
  items: QuickLogOutboxItem[];
  previewTotals?: NutritionOutboxQuickLogPayload["previewTotals"];
  clientRequestId?: string;
  timezone?: string;
  initialError?: unknown;
  deferUntil?: number;
}): Promise<NutritionOutboxRecord> {
  const targetUserId = input.userId ?? currentUserId;
  if (!targetUserId) {
    throw new Error("Sign in required before saving meal entries.");
  }
  if (currentUserId && input.userId && input.userId !== currentUserId) {
    throw new Error("Cannot enqueue meal entry for a different account.");
  }

  const baseRecord: NutritionOutboxRecord = {
    id: generateClientRequestId(),
    userId: targetUserId,
    schemaVersion: NUTRITION_OUTBOX_SCHEMA_VERSION,
    operation: "quick_log_meal",
    clientRequestId: input.clientRequestId || generateClientRequestId(),
    createdAt: Date.now(),
    date: input.date,
    timezone: input.timezone || getLocalTimezone(),
    status: "queued",
    attemptCount: 0,
    lastAttemptAt: null,
    nextRetryAt: null,
    leaseOwner: null,
    leaseToken: null,
    leaseExpiresAt: null,
    lastErrorCode: null,
    lastErrorMessage: null,
    conflicts: [],
    syncedAt: null,
    serverMealGroupId: null,
    serverEntryIds: [],
    payload: {
      label: input.label,
      ...(input.mealCategory ? { mealCategory: input.mealCategory } : {}),
      items: input.items,
      previewTotals: input.previewTotals ?? null,
    },
  };

  const { record, requiresAuthPause } = applyInitialRetryScheduling(baseRecord, input);

  await persistRecordMutation(targetUserId, (current) => [...current, record]);

  if (requiresAuthPause && currentUserId === targetUserId) {
    authRequired = true;
    notify();
  } else if (
    record.status === "queued" &&
    currentUserId === targetUserId &&
    canSync &&
    !authRequired &&
    isNavigatorOnline()
  ) {
    void flushNutritionOutbox();
  } else if (record.status === "retry_wait" && currentUserId === targetUserId) {
    scheduleNextRetryTimer();
  }

  return record;
}

async function withOptionalWebLock(fn: () => Promise<void>): Promise<void> {
  const locks =
    typeof navigator !== "undefined"
      ? (navigator as Navigator & {
          locks?: {
            request: (
              name: string,
              options: { ifAvailable: boolean },
              callback: (lock: unknown) => Promise<void>
            ) => Promise<void>;
          };
        }).locks
      : undefined;

  if (!locks?.request) {
    await fn();
    return;
  }

  await locks.request(WEB_LOCK_NAME, { ifAvailable: true }, async (lock) => {
    if (!lock) {
      // Another tab is currently flushing; skip overlapping run.
      return;
    }
    await fn();
  });
}

async function dispatchOutboxRecord(
  record: NutritionOutboxRecord,
  context: { epoch: number; targetUserId: string; signal: AbortSignal }
): Promise<{
  serverMealGroupId: string | null;
  serverEntryIds: string[];
  syncedDate: string;
}> {
  if (
    context.signal.aborted ||
    context.epoch !== sessionEpoch ||
    currentUserId !== context.targetUserId ||
    !canSync ||
    authRequired
  ) {
    throw Object.assign(new Error("Sync cancelled by session change"), {
      code: "ERR_CANCELED",
      name: "AbortError",
    });
  }

  let authTokenOverride: string | undefined;
  if (typeof localStorage !== "undefined") {
    const storedToken = localStorage.getItem("token");
    if (!storedToken) {
      throw {
        response: {
          status: 401,
          data: {
            code: "AUTH_REQUIRED",
            message: "Sign in again to sync pending nutrition entries.",
          },
        },
      };
    }
    authTokenOverride = storedToken;
  }

  const requestOptions = {
    ...(authTokenOverride !== undefined ? { authTokenOverride } : {}),
    skipUnauthorizedRedirect: true,
    signal: context.signal,
  };

  if (record.operation === "create_entry") {
    const item = record.payload.item;
    const entry = await createNutritionEntry(
      {
        date: record.date,
        ...(item.foodId ? { foodId: item.foodId } : {}),
        foodName: item.foodName,
        quantity: item.quantity,
        unit: item.unit.trim(),
        ...(item.mealCategory ? { mealCategory: item.mealCategory } : {}),
        clientRequestId: record.clientRequestId,
        ...(item.catalogSnapshot ? { catalogSnapshot: item.catalogSnapshot } : {}),
      },
      requestOptions
    );
    if (!entry || typeof entry !== "object" || typeof entry._id !== "string" || !entry._id.trim()) {
      throw new MalformedSyncResponseError("Server returned an invalid nutrition entry response.");
    }
    return {
      serverMealGroupId: typeof entry.mealGroupId === "string" ? entry.mealGroupId : null,
      serverEntryIds: [entry._id],
      syncedDate: typeof entry.date === "string" && entry.date ? entry.date : record.date,
    };
  }

  const res = await quickLogMeal(
    {
      date: record.date,
      ...(record.payload.mealCategory ? { mealCategory: record.payload.mealCategory } : {}),
      clientRequestId: record.clientRequestId,
      items: record.payload.items.map((item) => ({
        ...(item.foodId ? { foodId: item.foodId } : { foodName: item.foodName }),
        quantity: item.quantity,
        unit: item.unit.trim(),
        ...(item.catalogSnapshot ? { catalogSnapshot: item.catalogSnapshot } : {}),
      })),
    },
    requestOptions
  );
  if (
    !res ||
    typeof res !== "object" ||
    !Array.isArray(res.entries) ||
    res.entries.length === 0 ||
    res.entries.some(
      (entry) =>
        !entry || typeof entry !== "object" || typeof entry._id !== "string" || !entry._id.trim()
    )
  ) {
    throw new MalformedSyncResponseError("Server returned an invalid meal quick-log response.");
  }

  return {
    serverMealGroupId: typeof res.mealGroupId === "string" ? res.mealGroupId : null,
    serverEntryIds: res.entries.map((entry) => entry._id),
    syncedDate: typeof res.date === "string" && res.date ? res.date : record.date,
  };
}

export async function flushNutritionOutbox(
  options: { manual?: boolean } = {}
): Promise<void> {
  void options; // Manual flushes obey the same nextRetryAt eligibility rules as automatic flushes.
  const targetUserId = currentUserId;
  const epoch = sessionEpoch;

  if (inFlightFlush) {
    if (inFlightFlush.epoch === epoch) {
      return inFlightFlush.promise;
    }
    // Wait for a superseded user session's flush to exit before starting the new user's flush.
    await inFlightFlush.promise.catch(() => undefined);
    if (epoch !== sessionEpoch) {
      return;
    }
    if (inFlightFlush && inFlightFlush.epoch === epoch) {
      return inFlightFlush.promise;
    }
  }

  if (!targetUserId || !canSync || authRequired || !isNavigatorOnline()) {
    return;
  }

  const flushAbort = new AbortController();
  activeFlushAbortController = flushAbort;

  const run = async () => {
    await withOptionalWebLock(async () => {
      if (epoch !== sessionEpoch || currentUserId !== targetUserId || !canSync || authRequired) {
        return;
      }

      isSyncing = true;
      notify();
      const syncedDates = new Set<string>();

      try {
        // Track visited IDs so a failed item returning to retry_wait isn't re-picked in the same pass.
        const attemptedThisPass = new Set<string>();

        while (
          epoch === sessionEpoch &&
          currentUserId === targetUserId &&
          canSync &&
          !authRequired &&
          !flushAbort.signal.aborted &&
          isNavigatorOnline()
        ) {
          const claimed = await claimNextOutboxRecord({
            userId: targetUserId,
            attemptedThisPass,
          });
          if (!claimed.leased) {
            if (epoch === sessionEpoch && currentUserId === targetUserId) {
              records = claimed.snapshot;
              notify();
            }
            break;
          }

          const leasedRecord = claimed.leased;
          attemptedThisPass.add(leasedRecord.id);

          try {
            const result = await dispatchOutboxRecord(leasedRecord, {
              epoch,
              targetUserId,
              signal: flushAbort.signal,
            });
            const completedAt = Date.now();
            let wroteSynced = false;

            // Write completion into the ORIGINAL owner's outbox only if this tab still holds the claim.
            await persistRecordMutation(targetUserId, (list) =>
              pruneCompletedRecords(
                list.map((r) => {
                  if (!ownsClaim(r, leasedRecord)) return r;
                  wroteSynced = true;
                  return {
                    ...r,
                    status: "synced" as const,
                    syncedAt: completedAt,
                    serverMealGroupId: result.serverMealGroupId,
                    serverEntryIds: result.serverEntryIds,
                    leaseOwner: null,
                    leaseToken: null,
                    leaseExpiresAt: null,
                    nextRetryAt: null,
                    lastErrorCode: null,
                    lastErrorMessage: null,
                    conflicts: [],
                  };
                }),
                completedAt
              )
            );
            if (wroteSynced) {
              syncedDates.add(result.syncedDate);
            }
          } catch (error) {
            if (isAbortError(error, flushAbort.signal) && epoch !== sessionEpoch) {
              // Aborted due to account transition/logout: immediately release this tab's claim in the
              // original owner's store without penalizing attemptCount or showing a failure state.
              await persistRecordMutation(targetUserId, (list) =>
                list.map((r) =>
                  ownsClaim(r, leasedRecord)
                    ? {
                        ...r,
                        status: "queued" as const,
                        leaseOwner: null,
                        leaseToken: null,
                        leaseExpiresAt: null,
                      }
                    : r
                )
              );
              break;
            }

            const nextAttemptCount = leasedRecord.attemptCount + 1;
            const classification = classifySyncError(error, leasedRecord, nextAttemptCount);

            if (classification.kind === "auth_required") {
              let wroteAuthRequired = false;
              await persistRecordMutation(targetUserId, (list) =>
                list.map((r) => {
                  if (!ownsClaim(r, leasedRecord)) return r;
                  wroteAuthRequired = true;
                  return {
                    ...r,
                    status: "queued" as const,
                    leaseOwner: null,
                    leaseToken: null,
                    leaseExpiresAt: null,
                    lastErrorCode: "AUTH_REQUIRED",
                    lastErrorMessage: "Sign in again to sync pending nutrition entries.",
                  };
                })
              );
              if (wroteAuthRequired && epoch === sessionEpoch && currentUserId === targetUserId) {
                authRequired = true;
                break;
              }
              continue;
            }

            if (classification.kind === "retry") {
              const retryAt = Date.now() + classification.delayMs;
              await persistRecordMutation(targetUserId, (list) =>
                list.map((r) =>
                  ownsClaim(r, leasedRecord)
                    ? {
                        ...r,
                        status: "retry_wait" as const,
                        attemptCount: nextAttemptCount,
                        nextRetryAt: retryAt,
                        leaseOwner: null,
                        leaseToken: null,
                        leaseExpiresAt: null,
                        lastErrorCode: classification.code,
                        lastErrorMessage: classification.message,
                      }
                    : r
                )
              );
            } else {
              await persistRecordMutation(targetUserId, (list) =>
                list.map((r) =>
                  ownsClaim(r, leasedRecord)
                    ? {
                        ...r,
                        status: "needs_review" as const,
                        attemptCount: nextAttemptCount,
                        nextRetryAt: null,
                        leaseOwner: null,
                        leaseToken: null,
                        leaseExpiresAt: null,
                        lastErrorCode: classification.code,
                        lastErrorMessage: classification.message,
                        conflicts: classification.conflicts,
                      }
                    : r
                )
              );
            }
          }
        }
      } finally {
        if (epoch === sessionEpoch && currentUserId === targetUserId) {
          isSyncing = false;
          notify();
          scheduleNextRetryTimer();
        }
        if (
          syncedDates.size > 0 &&
          epoch === sessionEpoch &&
          currentUserId === targetUserId &&
          onSyncedCallback
        ) {
          onSyncedCallback(Array.from(syncedDates));
        }
      }
    });
  };

  const flushPromise = run().finally(() => {
    if (activeFlushAbortController === flushAbort) {
      activeFlushAbortController = null;
    }
    if (inFlightFlush?.promise === flushPromise) {
      inFlightFlush = null;
    }
  });
  inFlightFlush = { epoch, promise: flushPromise };

  return flushPromise;
}

export async function retryOutboxItem(mutationId: string): Promise<boolean> {
  const userId = currentUserId;
  if (!userId) return false;
  const now = Date.now();
  let eligible = false;

  await persistRecordMutation(userId, (list) =>
    list.map((r) => {
      if (r.id !== mutationId || r.userId !== userId) return r;
      if (r.status === "syncing" && r.leaseExpiresAt && r.leaseExpiresAt > now) {
        return r;
      }
      if (r.status === "retry_wait") {
        // Never clear an unexpired retry_wait / Retry-After deadline.
        if ((r.nextRetryAt ?? 0) > now) {
          return r;
        }
        eligible = true;
        return {
          ...r,
          status: "queued" as const,
          nextRetryAt: null,
          leaseOwner: null,
          leaseToken: null,
          leaseExpiresAt: null,
        };
      }
      if (r.status === "queued") {
        eligible = true;
        return {
          ...r,
          leaseOwner: null,
          leaseToken: null,
          leaseExpiresAt: null,
        };
      }
      return r;
    })
  );

  if (eligible && canSync && !authRequired && isNavigatorOnline()) {
    await flushNutritionOutbox();
  } else {
    scheduleNextRetryTimer();
  }
  return eligible;
}

export async function resolveAndResubmitOutboxItem(
  mutationId: string,
  update:
    | {
        operation: "create_entry";
        date?: string;
        payload: NutritionOutboxCreateEntryPayload;
      }
    | {
        operation: "quick_log_meal";
        date?: string;
        payload: NutritionOutboxQuickLogPayload;
      }
): Promise<boolean> {
  const userId = currentUserId;
  if (!userId) return false;
  const now = Date.now();
  let updated = false;

  // Fresh clientRequestId guarantees an intentional edited resubmission never replays the old request ID.
  const freshRequestId = generateClientRequestId();

  await persistRecordMutation(userId, (list) =>
    list.map((r) => {
      if (r.id !== mutationId || r.userId !== userId) return r;
      // Refuse resubmission while another claim holds an active unexpired lease.
      if (r.status === "syncing" && r.leaseExpiresAt && r.leaseExpiresAt > now) {
        return r;
      }
      updated = true;
      const base = {
        id: r.id,
        userId: r.userId,
        schemaVersion: r.schemaVersion,
        clientRequestId: freshRequestId,
        createdAt: r.createdAt,
        date: update.date ?? r.date,
        timezone: r.timezone,
        status: "queued" as const,
        attemptCount: 0,
        lastAttemptAt: null,
        nextRetryAt: null,
        leaseOwner: null,
        leaseToken: null,
        leaseExpiresAt: null,
        lastErrorCode: null,
        lastErrorMessage: null,
        conflicts: [],
        syncedAt: null,
        serverMealGroupId: null,
        serverEntryIds: [],
      };
      if (update.operation === "create_entry") {
        return { ...base, operation: "create_entry" as const, payload: update.payload };
      }
      return { ...base, operation: "quick_log_meal" as const, payload: update.payload };
    })
  );

  if (updated && canSync && !authRequired && isNavigatorOnline()) {
    await flushNutritionOutbox();
  }
  return updated;
}

export async function discardOutboxItem(mutationId: string): Promise<boolean> {
  const userId = currentUserId;
  if (!userId) return false;
  const now = Date.now();
  let removed = false;

  await persistRecordMutation(userId, (list) =>
    list.filter((r) => {
      if (r.id !== mutationId) return true;
      // Do not drop a mutation with an active unexpired lease mid-flight.
      if (r.status === "syncing" && r.leaseExpiresAt && r.leaseExpiresAt > now) {
        return true;
      }
      removed = true;
      return false;
    })
  );

  scheduleNextRetryTimer();
  return removed;
}

export function mountNutritionSyncListeners(): () => void {
  lifecycleMountCount += 1;
  if (lifecycleCleanup) {
    return () => {
      lifecycleMountCount = Math.max(0, lifecycleMountCount - 1);
      if (lifecycleMountCount === 0 && lifecycleCleanup) {
        const clean = lifecycleCleanup;
        lifecycleCleanup = null;
        clean();
      }
    };
  }

  const handleOnline = () => {
    void flushNutritionOutbox();
  };
  const handleOffline = () => {
    clearRetryTimer();
  };

  if (typeof window !== "undefined") {
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
  }

  const unsubscribeLifecycle = subscribeToAppLifecycle({
    onStateChange: (isActive) => {
      if (isActive) {
        void flushNutritionOutbox();
      }
    },
    onResume: () => {
      void flushNutritionOutbox();
    },
  });

  if (currentUserId && canSync && !authRequired && isNavigatorOnline()) {
    void flushNutritionOutbox();
  }

  lifecycleCleanup = () => {
    clearRetryTimer();
    unsubscribeLifecycle();
    if (typeof window !== "undefined") {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    }
  };

  return () => {
    lifecycleMountCount = Math.max(0, lifecycleMountCount - 1);
    if (lifecycleMountCount === 0 && lifecycleCleanup) {
      const clean = lifecycleCleanup;
      lifecycleCleanup = null;
      clean();
    }
  };
}

export function setNutritionOutboxJitterForTesting(fn: (() => number) | null): void {
  randomFn = fn ?? (() => Math.random());
}

export function resetNutritionOutboxForTesting(): void {
  clearRetryTimer();
  if (lifecycleCleanup) {
    lifecycleCleanup();
    lifecycleCleanup = null;
  }
  lifecycleMountCount = 0;
  sessionEpoch += 1;
  currentUserId = null;
  canSync = false;
  isSyncing = false;
  authRequired = false;
  records = [];
  inFlightFlush = null;
  activeFlushAbortController?.abort();
  activeFlushAbortController = null;
  onSyncedCallback = null;
  outboxWriteChains.clear();
  randomFn = () => Math.random();
  notify();
}
