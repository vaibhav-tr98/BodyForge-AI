const memoryStore = new Map<string, unknown>();

let mockAsyncIdbDelayMs = 0;

jest.mock("idb-keyval", () => ({
  get: jest.fn(async (key: string) => {
    if (mockAsyncIdbDelayMs > 0) {
      await new Promise((r) => setTimeout(r, mockAsyncIdbDelayMs));
    }
    return memoryStore.get(key);
  }),
  set: jest.fn(async (key: string, val: unknown) => {
    if (mockAsyncIdbDelayMs > 0) {
      await new Promise((r) => setTimeout(r, mockAsyncIdbDelayMs));
    }
    memoryStore.set(key, JSON.parse(JSON.stringify(val)));
  }),
  del: jest.fn(async (key: string) => {
    memoryStore.delete(key);
  }),
}));

const mockCreateNutritionEntry = jest.fn();
const mockQuickLogMeal = jest.fn();

jest.mock("../../services/nutrition.service", () => ({
  createNutritionEntry: (...args: unknown[]) => mockCreateNutritionEntry(...args),
}));

jest.mock("../../services/mealTemplate.service", () => ({
  quickLogMeal: (...args: unknown[]) => mockQuickLogMeal(...args),
}));

let lifecycleCallbacks: { onStateChange?: (active: boolean) => void; onResume?: () => void } | null = null;
const mockUnsubscribeLifecycle = jest.fn();
jest.mock("../../services/nativeApp.service", () => ({
  subscribeToAppLifecycle: (cb: {
    onStateChange?: (active: boolean) => void;
    onResume?: () => void;
  }) => {
    lifecycleCallbacks = cb;
    return mockUnsubscribeLifecycle;
  },
}));

import {
  discardOutboxItem,
  enqueueCreateNutritionEntry,
  enqueueQuickLogMeal,
  flushNutritionOutbox,
  getNutritionOutboxKey,
  getNutritionOutboxSnapshot,
  mountNutritionSyncListeners,
  resetNutritionOutboxForTesting,
  resolveAndResubmitOutboxItem,
  retryOutboxItem,
  setNutritionOutboxJitterForTesting,
  setNutritionSyncUserId,
  setOnNutritionSyncedCallback,
} from "../nutritionOutbox";
import {
  COMPLETED_OUTBOX_RETENTION_MS,
  MAX_COMPLETED_OUTBOX_RECORDS,
  NUTRITION_OUTBOX_SCHEMA_VERSION,
} from "../../types/nutritionOutbox.types";

function setOnline(online: boolean) {
  Object.defineProperty(navigator, "onLine", {
    configurable: true,
    value: online,
  });
}

describe("nutritionOutbox & synchronization engine", () => {
  beforeEach(() => {
    memoryStore.clear();
    mockAsyncIdbDelayMs = 0;
    mockCreateNutritionEntry.mockReset();
    mockQuickLogMeal.mockReset();
    mockUnsubscribeLifecycle.mockReset();
    lifecycleCallbacks = null;
    resetNutritionOutboxForTesting();
    setNutritionOutboxJitterForTesting(() => 0.5); // multiplier = 1.0 (deterministic)
    setOnline(false);
    // Ensure clean navigator.locks baseline
    Object.defineProperty(navigator, "locks", {
      configurable: true,
      value: undefined,
    });
  });

  it("durably enqueues offline, recovers on reload, preserves across logout, and isolates accounts", async () => {
    await setNutritionSyncUserId("user-a", { canSync: true });
    const created = await enqueueCreateNutritionEntry({
      date: "2026-12-20",
      item: {
        foodId: "f1",
        foodName: "Chicken Breast",
        quantity: 200,
        unit: "g",
        previewMacros: { calories: 330, protein: 62, carbs: 0, fat: 7 },
      },
    });

    expect(created.clientRequestId.length).toBeGreaterThanOrEqual(8);
    expect(memoryStore.has(getNutritionOutboxKey("user-a"))).toBe(true);

    // Logout hides User A's records from memory but preserves durable IDB outbox
    await setNutritionSyncUserId(null, { canSync: false });
    expect(getNutritionOutboxSnapshot().records).toHaveLength(0);
    expect(memoryStore.has(getNutritionOutboxKey("user-a"))).toBe(true);

    // Switching to User B never exposes or syncs User A's entries
    setOnline(true);
    await setNutritionSyncUserId("user-b", { canSync: true });
    expect(getNutritionOutboxSnapshot().records).toHaveLength(0);
    expect(mockCreateNutritionEntry).not.toHaveBeenCalled();

    // Re-logging in as User A recovers the preserved entry and syncs with the SAME clientRequestId
    mockCreateNutritionEntry.mockResolvedValueOnce({
      _id: "srv-1",
      date: "2026-12-20",
      foodName: "Chicken Breast",
      calories: 330,
      protein: 62,
      carbs: 0,
      fat: 7,
    });
    const onSynced = jest.fn();
    setOnNutritionSyncedCallback(onSynced);

    await setNutritionSyncUserId("user-a", { canSync: true });
    await flushNutritionOutbox();

    expect(mockCreateNutritionEntry).toHaveBeenCalledTimes(1);
    expect(mockCreateNutritionEntry.mock.calls[0][0].clientRequestId).toBe(created.clientRequestId);
    expect(onSynced).toHaveBeenCalledWith(["2026-12-20"]);
    expect(getNutritionOutboxSnapshot().records[0].status).toBe("synced");
  });

  it("recovers stale syncing leases and drops malformed schema records safely", async () => {
    memoryStore.set(getNutritionOutboxKey("user-a"), {
      version: NUTRITION_OUTBOX_SCHEMA_VERSION,
      userId: "user-a",
      records: [
        { bad: true },
        {
          id: "stale-1",
          userId: "user-a",
          schemaVersion: 1,
          operation: "create_entry",
          clientRequestId: "stale-req-0001",
          createdAt: Date.now() - 1000,
          date: "2026-12-21",
          timezone: "UTC",
          status: "syncing",
          attemptCount: 0,
          lastAttemptAt: Date.now() - 60_000,
          nextRetryAt: null,
          leaseOwner: "dead-tab",
          leaseExpiresAt: Date.now() - 10_000,
          lastErrorCode: null,
          lastErrorMessage: null,
          conflicts: [],
          syncedAt: null,
          serverMealGroupId: null,
          serverEntryIds: [],
          payload: { item: { foodName: "Rice", quantity: 100, unit: "g" } },
        },
        {
          id: "wrong-user",
          userId: "user-other",
          schemaVersion: 1,
          operation: "create_entry",
          clientRequestId: "other-req-0001",
          createdAt: Date.now() - 500,
          date: "2026-12-21",
          timezone: "UTC",
          status: "queued",
          attemptCount: 0,
          lastAttemptAt: null,
          nextRetryAt: null,
          leaseOwner: null,
          leaseExpiresAt: null,
          lastErrorCode: null,
          lastErrorMessage: null,
          conflicts: [],
          syncedAt: null,
          serverMealGroupId: null,
          serverEntryIds: [],
          payload: { item: { foodName: "Secret", quantity: 100, unit: "g" } },
        },
      ],
    });

    await setNutritionSyncUserId("user-a", { canSync: false });
    const recs = getNutritionOutboxSnapshot().records;
    expect(recs).toHaveLength(1);
    expect(recs[0].id).toBe("stale-1");
    expect(recs[0].status).toBe("queued");
    expect(recs[0].leaseExpiresAt).toBeNull();
  });

  it("processes FIFO single-flight, continues past needs_review, and assigns fresh clientRequestId on conflict edit", async () => {
    await setNutritionSyncUserId("user-a", { canSync: false });
    const first = await enqueueCreateNutritionEntry({
      date: "2026-12-22",
      item: { foodId: "f-changed", foodName: "Old Chicken", quantity: 100, unit: "g" },
    });
    const second = await enqueueQuickLogMeal({
      date: "2026-12-22",
      label: "Post-workout meal",
      items: [{ foodId: "f-rice", foodName: "Rice", quantity: 150, unit: "g" }],
    });

    mockCreateNutritionEntry.mockRejectedValueOnce({
      response: {
        status: 409,
        data: {
          code: "FOOD_CATALOG_CHANGED",
          message: "Catalog changed",
          details: {
            conflicts: [
              {
                itemIndex: 0,
                foodId: "f-changed",
                foodName: "Old Chicken",
                reason: "catalog_changed",
                message: "Updated calories",
                expectedSnapshot: null,
                currentFood: {
                  _id: "f-changed",
                  name: "Updated Chicken",
                  baseQuantity: 100,
                  baseUnit: "g",
                  servings: [],
                  perBaseNutrition: { calories: 190, protein: 30, carbs: 0, fat: 6 },
                  fingerprint: "v1|100|g|190|30|0|6|",
                },
              },
            ],
          },
        },
      },
    });
    mockQuickLogMeal.mockResolvedValueOnce({
      mealGroupId: "mg-ok",
      date: "2026-12-22",
      entries: [{ _id: "e-1" }],
      totals: { calories: 195, protein: 4, carbs: 42, fat: 0 },
    });

    setOnline(true);
    await setNutritionSyncUserId("user-a", { canSync: true });
    // Trigger overlapping flushes to verify single-flight
    await Promise.all([flushNutritionOutbox(), flushNutritionOutbox()]);

    expect(mockCreateNutritionEntry).toHaveBeenCalledTimes(1);
    expect(mockQuickLogMeal).toHaveBeenCalledTimes(1);

    const recs = getNutritionOutboxSnapshot().records;
    const rec1 = recs.find((r) => r.id === first.id)!;
    const rec2 = recs.find((r) => r.id === second.id)!;
    expect(rec1.status).toBe("needs_review");
    expect(rec2.status).toBe("synced");

    // Resolving conflict issues a FRESH clientRequestId and retries successfully
    mockCreateNutritionEntry.mockResolvedValueOnce({
      _id: "e-fixed",
      date: "2026-12-22",
      foodName: "Updated Chicken",
      calories: 190,
      protein: 30,
      carbs: 0,
      fat: 6,
    });
    await resolveAndResubmitOutboxItem(first.id, {
      operation: "create_entry",
      date: "2026-12-22",
      payload: {
        item: {
          foodId: "f-changed",
          foodName: "Updated Chicken",
          quantity: 100,
          unit: "g",
        },
      },
    });

    const newReqId = mockCreateNutritionEntry.mock.calls[1][0].clientRequestId;
    expect(newReqId).not.toBe(first.clientRequestId);
    expect(getNutritionOutboxSnapshot().records.find((r) => r.id === first.id)?.status).toBe("synced");
  });

  it("handles 429 Retry-After, 5xx backoff, 401 auth pause, and enforces deadlines on manual flush and retry", async () => {
    const dateSpy = jest.spyOn(Date, "now");
    let fakeNow = 1_700_000_000_000;
    dateSpy.mockImplementation(() => fakeNow);

    try {
      await setNutritionSyncUserId("user-a", { canSync: false });
      const item429 = await enqueueCreateNutritionEntry({
        date: "2026-12-22",
        item: { foodName: "Oats", quantity: 50, unit: "g" },
      });

      setOnline(true);
      mockCreateNutritionEntry.mockRejectedValueOnce({
        response: {
          status: 429,
          headers: { "Retry-After": "12" },
          data: { message: "Too many requests" },
        },
      });
      await setNutritionSyncUserId("user-a", { canSync: true });
      await flushNutritionOutbox();

      const after429 = getNutritionOutboxSnapshot().records.find((r) => r.id === item429.id)!;
      expect(after429.status).toBe("retry_wait");
      expect(after429.attemptCount).toBe(1);
      expect(after429.nextRetryAt).toBe(fakeNow + 12_000);

      // Manual flush, per-item retry, and reconnect MUST NOT bypass active Retry-After deadline.
      await flushNutritionOutbox({ manual: true });
      expect(await retryOutboxItem(item429.id)).toBe(false);
      await flushNutritionOutbox();
      expect(mockCreateNutritionEntry).toHaveBeenCalledTimes(1);
      const stillDeferred = getNutritionOutboxSnapshot().records.find((r) => r.id === item429.id)!;
      expect(stillDeferred.nextRetryAt).toBe(fakeNow + 12_000);

      // Advance past 12s deadline -> 5xx triggers exponential backoff (attempt 2 => 4000ms at jitter 1.0).
      fakeNow += 12_001;
      mockCreateNutritionEntry.mockRejectedValueOnce({
        response: { status: 503, data: { message: "Unavailable" } },
      });
      await flushNutritionOutbox({ manual: true });
      const after503 = getNutritionOutboxSnapshot().records.find((r) => r.id === item429.id)!;
      expect(after503.status).toBe("retry_wait");
      expect(after503.attemptCount).toBe(2);
      expect(after503.lastErrorCode).toBe("HTTP_503");
      expect(after503.nextRetryAt).toBe(fakeNow + 4_000);

      // Manual flush before 503 backoff expires is also blocked.
      await flushNutritionOutbox({ manual: true });
      expect(mockCreateNutritionEntry).toHaveBeenCalledTimes(2);

      // Advance past 503 backoff -> 401 pauses queue until re-authentication without losing data.
      fakeNow += 4_001;
      mockCreateNutritionEntry.mockRejectedValueOnce({
        response: { status: 401, data: { message: "Unauthorized" } },
      });
      await flushNutritionOutbox();
      expect(getNutritionOutboxSnapshot().authRequired).toBe(true);
      const after401 = getNutritionOutboxSnapshot().records.find((r) => r.id === item429.id)!;
      expect(after401.status).toBe("queued");

      // Calling flush while authRequired does not hammer server.
      await flushNutritionOutbox({ manual: true });
      expect(mockCreateNutritionEntry).toHaveBeenCalledTimes(3);

      // Can still explicitly discard.
      expect(await discardOutboxItem(item429.id)).toBe(true);
      expect(getNutritionOutboxSnapshot().records).toHaveLength(0);
    } finally {
      dateSpy.mockRestore();
    }
  });

  it("prunes old completed entries while never pruning pending or needs_review records", async () => {
    const now = Date.now();
    const oldCompleted = Array.from({ length: MAX_COMPLETED_OUTBOX_RECORDS + 5 }, (_, idx) => ({
      id: `done-${idx}`,
      userId: "user-a",
      schemaVersion: 1,
      operation: "create_entry",
      clientRequestId: `done-req-${String(idx).padStart(4, "0")}`,
      createdAt: now - 1000 * (idx + 1),
      date: "2026-12-20",
      timezone: "UTC",
      status: "synced",
      attemptCount: 0,
      lastAttemptAt: now - 1000,
      nextRetryAt: null,
      leaseOwner: null,
      leaseExpiresAt: null,
      lastErrorCode: null,
      lastErrorMessage: null,
      conflicts: [],
      syncedAt: idx === 0 ? now - COMPLETED_OUTBOX_RETENTION_MS - 5000 : now - 500 * idx,
      serverMealGroupId: null,
      serverEntryIds: [`srv-${idx}`],
      payload: { item: { foodName: "Egg", quantity: 1, unit: "piece" } },
    }));

    const oldNeedsReview = {
      ...oldCompleted[0],
      id: "keep-review",
      clientRequestId: "keep-review-0001",
      status: "needs_review",
      syncedAt: null,
      createdAt: now - COMPLETED_OUTBOX_RETENTION_MS * 10,
    };

    memoryStore.set(getNutritionOutboxKey("user-a"), {
      version: NUTRITION_OUTBOX_SCHEMA_VERSION,
      userId: "user-a",
      records: [oldNeedsReview, ...oldCompleted],
    });

    await setNutritionSyncUserId("user-a", { canSync: false });
    const loaded = getNutritionOutboxSnapshot().records;
    expect(loaded.some((r) => r.id === "keep-review")).toBe(true);
    expect(loaded.filter((r) => r.status === "synced").length).toBeLessThanOrEqual(
      MAX_COMPLETED_OUTBOX_RECORDS
    );
    expect(loaded.some((r) => r.id === "done-0")).toBe(false);
  });

  it("respects Web Locks for multi-tab exclusivity and cleans up StrictMode lifecycle listeners", async () => {
    const mockLockRequest = jest.fn(async (_name, _opts, cb) => {
      // Simulate another tab holding the lock
      await cb(null);
    });
    Object.defineProperty(navigator, "locks", {
      configurable: true,
      value: { request: mockLockRequest },
    });

    await setNutritionSyncUserId("user-a", { canSync: false });
    await enqueueCreateNutritionEntry({
      date: "2026-12-22",
      item: { foodName: "Banana", quantity: 1, unit: "piece" },
    });
    setOnline(true);
    await setNutritionSyncUserId("user-a", { canSync: true });
    await flushNutritionOutbox();

    expect(mockLockRequest).toHaveBeenCalled();
    expect(mockCreateNutritionEntry).not.toHaveBeenCalled();

    // StrictMode double mount ref-counting + clean unsubscribe
    const unsub1 = mountNutritionSyncListeners();
    const unsub2 = mountNutritionSyncListeners();
    expect(lifecycleCallbacks).not.toBeNull();
    unsub1();
    expect(mockUnsubscribeLifecycle).not.toHaveBeenCalled();
    unsub2();
    expect(mockUnsubscribeLifecycle).toHaveBeenCalledTimes(1);
  });

  it("serializes concurrent enqueue, discard, and flush operations with zero lost updates", async () => {
    mockAsyncIdbDelayMs = 5;
    await setNutritionSyncUserId("user-a", { canSync: false });

    // 1. Concurrent bulk enqueue must preserve every single record.
    const enqueued = await Promise.all([
      enqueueCreateNutritionEntry({
        date: "2026-12-23",
        item: { foodName: "Item 1", quantity: 100, unit: "g" },
      }),
      enqueueCreateNutritionEntry({
        date: "2026-12-23",
        item: { foodName: "Item 2", quantity: 100, unit: "g" },
      }),
      enqueueCreateNutritionEntry({
        date: "2026-12-23",
        item: { foodName: "Item 3", quantity: 100, unit: "g" },
      }),
    ]);
    expect(getNutritionOutboxSnapshot().records).toHaveLength(3);

    // 2. Concurrent enqueue + discard must retain new item while keeping discarded item deleted.
    const [, item4] = await Promise.all([
      discardOutboxItem(enqueued[1].id),
      enqueueCreateNutritionEntry({
        date: "2026-12-23",
        item: { foodName: "Item 4", quantity: 100, unit: "g" },
      }),
    ]);
    const afterConcurrent = getNutritionOutboxSnapshot().records.map((r) => r.id).sort();
    expect(afterConcurrent).toEqual([enqueued[0].id, enqueued[2].id, item4.id].sort());

    // 3. Concurrent enqueue during an active flush must neither lose the new entry nor clobber synced status.
    let resolveFirstDispatch!: (val: unknown) => void;
    const firstDispatchStarted = new Promise<void>((resolve) => {
      mockCreateNutritionEntry.mockImplementationOnce(
        () =>
          new Promise((res) => {
            resolveFirstDispatch = res;
            resolve();
          })
      );
    });
    mockCreateNutritionEntry.mockImplementation(async (payload: { foodName: string; date: string }) => ({
      _id: `srv-${payload.foodName}`,
      date: payload.date,
      foodName: payload.foodName,
      calories: 100,
      protein: 10,
      carbs: 10,
      fat: 2,
    }));

    setOnline(true);
    await setNutritionSyncUserId("user-a", { canSync: true });
    await firstDispatchStarted;

    const item5 = await enqueueCreateNutritionEntry({
      date: "2026-12-23",
      item: { foodName: "Item 5", quantity: 100, unit: "g" },
    });

    resolveFirstDispatch({
      _id: "srv-Item 1",
      date: "2026-12-23",
      foodName: "Item 1",
      calories: 100,
      protein: 10,
      carbs: 10,
      fat: 2,
    });
    await flushNutritionOutbox();

    const finalRecords = getNutritionOutboxSnapshot().records;
    expect(finalRecords).toHaveLength(4);
    expect(finalRecords.find((r) => r.id === enqueued[0].id)?.status).toBe("synced");
    expect(finalRecords.find((r) => r.id === enqueued[2].id)?.status).toBe("synced");
    expect(finalRecords.find((r) => r.id === item4.id)?.status).toBe("synced");
    expect(finalRecords.find((r) => r.id === item5.id)?.status).toBe("synced");
  });

  it("isolates User A logout and User B login while User A sync is in flight", async () => {
    await setNutritionSyncUserId("user-a", { canSync: false });
    const userAItem = await enqueueCreateNutritionEntry({
      date: "2026-12-24",
      item: { foodName: "User A Oats", quantity: 50, unit: "g" },
    });

    await setNutritionSyncUserId("user-b", { canSync: false });
    const userBItem = await enqueueCreateNutritionEntry({
      date: "2026-12-24",
      item: { foodName: "User B Eggs", quantity: 2, unit: "piece" },
    });

    let resolveUserADispatch!: (val: unknown) => void;
    const userADispatchStarted = new Promise<void>((resolve) => {
      mockCreateNutritionEntry.mockImplementationOnce(
        () =>
          new Promise((res) => {
            resolveUserADispatch = res;
            resolve();
          })
      );
    });
    const userBOnSynced = jest.fn();

    setOnline(true);
    await setNutritionSyncUserId("user-a", { canSync: true });
    await userADispatchStarted;

    // Logout User A and immediately switch to User B while User A's HTTP call is still unresolved.
    await setNutritionSyncUserId(null, { canSync: false });
    expect(getNutritionOutboxSnapshot().records).toHaveLength(0);

    setOnNutritionSyncedCallback(userBOnSynced);
    mockCreateNutritionEntry.mockResolvedValueOnce({
      _id: "srv-b-1",
      date: "2026-12-24",
      foodName: "User B Eggs",
      calories: 140,
      protein: 12,
      carbs: 1,
      fat: 10,
    });
    const userBSwitch = setNutritionSyncUserId("user-b", { canSync: true });

    // User B must not dispatch before User A's superseded flush settles.
    expect(mockCreateNutritionEntry).toHaveBeenCalledTimes(1);

    resolveUserADispatch({
      _id: "srv-a-1",
      date: "2026-12-24",
      foodName: "User A Oats",
      calories: 190,
      protein: 7,
      carbs: 34,
      fat: 3,
    });
    await userBSwitch;
    await flushNutritionOutbox();

    // User B sees ONLY User B's record and receives ONLY User B's callback.
    const userBRecords = getNutritionOutboxSnapshot().records;
    expect(userBRecords).toHaveLength(1);
    expect(userBRecords[0].id).toBe(userBItem.id);
    expect(userBRecords[0].status).toBe("synced");
    expect(userBOnSynced).toHaveBeenCalledTimes(1);
    expect(userBOnSynced).toHaveBeenCalledWith(["2026-12-24"]);

    // Switching back to User A confirms User A's record reconciled cleanly in User A's own store.
    await setNutritionSyncUserId("user-a", { canSync: false });
    const userARecords = getNutritionOutboxSnapshot().records;
    expect(userARecords).toHaveLength(1);
    expect(userARecords[0].id).toBe(userAItem.id);
    expect(userARecords[0].status).toBe("synced");
  });

  it("recovers from read-only fallback mode (canSync: false) to active sync (canSync: true)", async () => {
    setOnline(true);
    await setNutritionSyncUserId("user-a", { canSync: false });
    await enqueueCreateNutritionEntry({
      date: "2026-12-25",
      item: { foodName: "Curd", quantity: 100, unit: "g" },
    });

    // While canSync is false (unverified offline token fallback), zero network calls fire.
    await flushNutritionOutbox({ manual: true });
    expect(mockCreateNutritionEntry).not.toHaveBeenCalled();
    expect(getNutritionOutboxSnapshot().records[0].status).toBe("queued");

    mockCreateNutritionEntry.mockResolvedValueOnce({
      _id: "srv-curd-1",
      date: "2026-12-25",
      foodName: "Curd",
      calories: 61,
      protein: 3.5,
      carbs: 4.7,
      fat: 3.3,
    });

    await setNutritionSyncUserId("user-a", { canSync: true });
    await flushNutritionOutbox();

    expect(mockCreateNutritionEntry).toHaveBeenCalledTimes(1);
    expect(getNutritionOutboxSnapshot().records[0].status).toBe("synced");
  });

  it("classifies malformed 200/201 responses as needs_review instead of infinite retries", async () => {
    setOnline(true);
    await setNutritionSyncUserId("user-a", { canSync: false });

    const singleMissing = await enqueueCreateNutritionEntry({
      date: "2026-12-26",
      item: { foodName: "Single Missing", quantity: 100, unit: "g" },
    });
    const singleNoId = await enqueueCreateNutritionEntry({
      date: "2026-12-26",
      item: { foodName: "Single No ID", quantity: 100, unit: "g" },
    });
    const qlMissingEntries = await enqueueQuickLogMeal({
      date: "2026-12-26",
      label: "Meal Missing Entries",
      items: [{ foodName: "Rice", quantity: 100, unit: "g" }],
    });
    const qlNonArray = await enqueueQuickLogMeal({
      date: "2026-12-26",
      label: "Meal Non Array",
      items: [{ foodName: "Rice", quantity: 100, unit: "g" }],
    });
    const qlMissingEntryId = await enqueueQuickLogMeal({
      date: "2026-12-26",
      label: "Meal Missing Entry ID",
      items: [{ foodName: "Rice", quantity: 100, unit: "g" }],
    });

    mockCreateNutritionEntry
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ date: "2026-12-26", foodName: "Single No ID" });
    mockQuickLogMeal
      .mockResolvedValueOnce({ mealGroupId: "mg-1", date: "2026-12-26" })
      .mockResolvedValueOnce({ mealGroupId: "mg-2", date: "2026-12-26", entries: "not-an-array" })
      .mockResolvedValueOnce({ mealGroupId: "mg-3", date: "2026-12-26", entries: [{ date: "2026-12-26" }] });

    await setNutritionSyncUserId("user-a", { canSync: true });
    await flushNutritionOutbox();

    const recs = getNutritionOutboxSnapshot().records;
    for (const id of [
      singleMissing.id,
      singleNoId.id,
      qlMissingEntries.id,
      qlNonArray.id,
      qlMissingEntryId.id,
    ]) {
      const found = recs.find((r) => r.id === id)!;
      expect(found.status).toBe("needs_review");
      expect(found.lastErrorCode).toBe("MALFORMED_SERVER_RESPONSE");
      expect(found.nextRetryAt).toBeNull();
    }

    // Subsequent flush does not infinitely retry malformed items.
    await flushNutritionOutbox({ manual: true });
    expect(mockCreateNutritionEntry).toHaveBeenCalledTimes(2);
    expect(mockQuickLogMeal).toHaveBeenCalledTimes(3);
  });

  it("respects Retry-After on 429 and backoff on 503 during online fallback enqueue without bypass on manual flush or reconnect", async () => {
    const dateSpy = jest.spyOn(Date, "now");
    let fakeNow = 1_700_000_100_000;
    dateSpy.mockImplementation(() => fakeNow);

    try {
      setOnline(true);
      await setNutritionSyncUserId("user-a", { canSync: true });

      const rateLimited = await enqueueCreateNutritionEntry({
        date: "2026-12-27",
        clientRequestId: "retry-after-req-0001",
        item: { foodName: "Banana", quantity: 1, unit: "piece" },
        initialError: {
          response: {
            status: 429,
            headers: { "Retry-After": "60" },
            data: { message: "Too many requests" },
          },
        },
      });

      expect(rateLimited.status).toBe("retry_wait");
      expect(rateLimited.nextRetryAt).toBe(fakeNow + 60_000);
      expect(rateLimited.clientRequestId).toBe("retry-after-req-0001");
      expect(mockCreateNutritionEntry).not.toHaveBeenCalled();

      const serverErr = await enqueueQuickLogMeal({
        date: "2026-12-27",
        clientRequestId: "backoff-503-req-0001",
        label: "Post-workout",
        items: [{ foodName: "Chicken", quantity: 100, unit: "g" }],
        initialError: {
          response: {
            status: 503,
            data: { message: "Service unavailable" },
          },
        },
      });

      expect(serverErr.status).toBe("retry_wait");
      expect(serverErr.nextRetryAt).toBe(fakeNow + 2_000);
      expect(mockQuickLogMeal).not.toHaveBeenCalled();

      // Auto flush, manual flush, and per-item retry all skip deferred items before deadline expires.
      await flushNutritionOutbox();
      await flushNutritionOutbox({ manual: true });
      expect(await retryOutboxItem(rateLimited.id)).toBe(false);
      expect(await retryOutboxItem(serverErr.id)).toBe(false);
      expect(mockCreateNutritionEntry).not.toHaveBeenCalled();
      expect(mockQuickLogMeal).not.toHaveBeenCalled();

      // Advance past 503 deadline (2s) while 429 (60s) is still active -> ONLY 503 item syncs!
      fakeNow += 2_001;
      mockQuickLogMeal.mockResolvedValueOnce({
        mealGroupId: "mg-503",
        date: "2026-12-27",
        entries: [{ _id: "srv-ch-1" }],
      });
      await flushNutritionOutbox();
      expect(mockQuickLogMeal).toHaveBeenCalledTimes(1);
      expect(mockQuickLogMeal.mock.calls[0][0].clientRequestId).toBe("backoff-503-req-0001");
      expect(mockCreateNutritionEntry).not.toHaveBeenCalled();

      // Advance past 429 deadline (60s) -> per-item retry succeeds and preserves original clientRequestId.
      fakeNow += 58_000;
      mockCreateNutritionEntry.mockResolvedValueOnce({
        _id: "srv-banana-1",
        date: "2026-12-27",
        foodName: "Banana",
      });
      expect(await retryOutboxItem(rateLimited.id)).toBe(true);
      expect(mockCreateNutritionEntry).toHaveBeenCalledTimes(1);
      expect(mockCreateNutritionEntry.mock.calls[0][0].clientRequestId).toBe("retry-after-req-0001");

      // Genuine offline enqueue (no initialError) remains immediately eligible when online.
      setOnline(false);
      const offlineItem = await enqueueCreateNutritionEntry({
        date: "2026-12-27",
        item: { foodName: "Egg", quantity: 2, unit: "piece" },
      });
      expect(offlineItem.status).toBe("queued");
      expect(offlineItem.nextRetryAt).toBeNull();

      // discardOutboxItem returns false and keeps the record when an unexpired syncing lease exists.
      const raw = memoryStore.get(getNutritionOutboxKey("user-a")) as {
        version: number;
        userId: string;
        records: Array<Record<string, unknown>>;
      };
      const target = raw.records.find((r) => r.id === offlineItem.id)!;
      target.status = "syncing";
      target.leaseOwner = "other-tab";
      target.leaseExpiresAt = fakeNow + 60_000;
      memoryStore.set(getNutritionOutboxKey("user-a"), raw);
      expect(await discardOutboxItem(offlineItem.id)).toBe(false);
      expect(getNutritionOutboxSnapshot().records.some((r) => r.id === offlineItem.id)).toBe(true);
    } finally {
      dateSpy.mockRestore();
    }
  });

  it("fences late completion, retry, needs_review, and 401 writebacks behind leaseOwner and leaseToken", async () => {
    setOnline(true);
    await setNutritionSyncUserId("user-a", { canSync: false });
    const rec = await enqueueCreateNutritionEntry({
      date: "2026-12-28",
      item: { foodName: "Paneer", quantity: 100, unit: "g" },
    });

    const onSynced = jest.fn();
    setOnNutritionSyncedCallback(onSynced);

    const replaceInIdb = (patch: Record<string, unknown>) => {
      const raw = memoryStore.get(getNutritionOutboxKey("user-a")) as {
        version: number;
        userId: string;
        records: Array<Record<string, unknown>>;
      };
      const target = raw.records.find((r) => r.id === rec.id)!;
      Object.assign(target, patch);
      memoryStore.set(getNutritionOutboxKey("user-a"), raw);
    };

    const readFromIdb = () => {
      const raw = memoryStore.get(getNutritionOutboxKey("user-a")) as {
        records: Array<Record<string, unknown>>;
      };
      return raw.records.find((r) => r.id === rec.id)!;
    };

    // Case 1: Tab A completes late after Tab B reclaimed with new leaseOwner/leaseToken.
    let resolveLateOk!: (v: unknown) => void;
    let markOkStarted!: () => void;
    const okStarted = new Promise<void>((res) => {
      markOkStarted = res;
    });
    mockCreateNutritionEntry.mockImplementationOnce(
      () =>
        new Promise((res) => {
          resolveLateOk = res;
          markOkStarted();
        })
    );
    await setNutritionSyncUserId("user-a", { canSync: true });
    await okStarted;
    const tabBExpiresAt = Date.now() + 60_000;
    replaceInIdb({
      status: "syncing",
      leaseOwner: "tab-b",
      leaseToken: "tab-b-token-1",
      leaseExpiresAt: tabBExpiresAt,
    });
    resolveLateOk({ _id: "stale-srv-1", date: "2026-12-28", foodName: "Paneer" });
    await flushNutritionOutbox();
    expect(readFromIdb().leaseOwner).toBe("tab-b");
    expect(readFromIdb().leaseToken).toBe("tab-b-token-1");
    expect(readFromIdb().status).toBe("syncing");
    expect(onSynced).not.toHaveBeenCalled();

    // Case 2: Tab A fails late with 401 after Tab B reclaimed & synced -> never regresses or sets authRequired.
    replaceInIdb({ status: "queued", leaseOwner: null, leaseToken: null, leaseExpiresAt: null });
    let rejectLate401!: (err: unknown) => void;
    let mark401Started!: () => void;
    const started401 = new Promise<void>((res) => {
      mark401Started = res;
    });
    mockCreateNutritionEntry.mockImplementationOnce(
      () =>
        new Promise((_res, rej) => {
          rejectLate401 = rej;
          mark401Started();
        })
    );
    const flush401 = flushNutritionOutbox();
    await started401;
    replaceInIdb({
      status: "synced",
      syncedAt: Date.now(),
      serverEntryIds: ["tab-b-srv"],
      leaseOwner: null,
      leaseToken: null,
      leaseExpiresAt: null,
    });
    rejectLate401({ response: { status: 401, data: { message: "Expired" } } });
    await flush401;
    expect(readFromIdb().status).toBe("synced");
    expect(readFromIdb().serverEntryIds).toEqual(["tab-b-srv"]);
    expect(getNutritionOutboxSnapshot().authRequired).toBe(false);

    // Case 3: Tab A fails late with 503 after Tab B reclaimed -> Tab B's claim remains intact.
    replaceInIdb({
      status: "queued",
      syncedAt: null,
      serverEntryIds: [],
      leaseOwner: null,
      leaseToken: null,
      leaseExpiresAt: null,
    });
    let rejectLate503!: (err: unknown) => void;
    let mark503Started!: () => void;
    const started503 = new Promise<void>((res) => {
      mark503Started = res;
    });
    mockCreateNutritionEntry.mockImplementationOnce(
      () =>
        new Promise((_res, rej) => {
          rejectLate503 = rej;
          mark503Started();
        })
    );
    const flush503 = flushNutritionOutbox();
    await started503;
    replaceInIdb({
      status: "syncing",
      leaseOwner: "tab-b",
      leaseToken: "tab-b-token-2",
      leaseExpiresAt: Date.now() + 60_000,
    });
    rejectLate503({ response: { status: 503, data: { message: "Down" } } });
    await flush503;
    expect(readFromIdb().status).toBe("syncing");
    expect(readFromIdb().leaseToken).toBe("tab-b-token-2");
    expect(readFromIdb().attemptCount).toBe(0);
  });

  it("blocks resolveAndResubmitOutboxItem during active unexpired lease and allows after expiry or release", async () => {
    setOnline(true);
    await setNutritionSyncUserId("user-a", { canSync: false });
    const rec = await enqueueCreateNutritionEntry({
      date: "2026-12-28",
      item: { foodName: "Curd", quantity: 100, unit: "g" },
    });

    const updateRaw = (patch: Record<string, unknown>) => {
      const raw = memoryStore.get(getNutritionOutboxKey("user-a")) as {
        version: number;
        userId: string;
        records: Array<Record<string, unknown>>;
      };
      Object.assign(raw.records[0], patch);
      memoryStore.set(getNutritionOutboxKey("user-a"), raw);
    };

    // Active unexpired lease -> refused, original clientRequestId and lease preserved.
    updateRaw({
      status: "syncing",
      leaseOwner: "other-tab",
      leaseToken: "active-tok",
      leaseExpiresAt: Date.now() + 60_000,
    });
    const blocked = await resolveAndResubmitOutboxItem(rec.id, {
      operation: "create_entry",
      payload: { item: { foodName: "Curd Updated", quantity: 150, unit: "g" } },
    });
    expect(blocked).toBe(false);
    expect(getNutritionOutboxSnapshot().records[0].clientRequestId).toBe(rec.clientRequestId);
    expect(getNutritionOutboxSnapshot().records[0].leaseOwner).toBe("other-tab");

    // Expired lease -> allowed, assigns fresh clientRequestId and queues cleanly.
    updateRaw({
      leaseExpiresAt: Date.now() - 1_000,
    });
    mockCreateNutritionEntry.mockResolvedValueOnce({
      _id: "srv-curd-resub",
      date: "2026-12-28",
      foodName: "Curd Updated",
    });
    const allowed = await resolveAndResubmitOutboxItem(rec.id, {
      operation: "create_entry",
      payload: { item: { foodName: "Curd Updated", quantity: 150, unit: "g" } },
    });
    expect(allowed).toBe(true);
    expect(getNutritionOutboxSnapshot().records[0].clientRequestId).not.toBe(rec.clientRequestId);
    await setNutritionSyncUserId("user-a", { canSync: true });
    await flushNutritionOutbox();
    expect(getNutritionOutboxSnapshot().records[0].status).toBe("synced");

    // Cross-user isolation: User B cannot resubmit User A's mutation ID.
    await setNutritionSyncUserId("user-b", { canSync: false });
    const crossUser = await resolveAndResubmitOutboxItem(rec.id, {
      operation: "create_entry",
      payload: { item: { foodName: "Hijack", quantity: 1, unit: "g" } },
    });
    expect(crossUser).toBe(false);
  });
});
