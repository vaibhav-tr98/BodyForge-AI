import crypto from "crypto";
import mongoose from "mongoose";
import { AppError } from "../errors/AppError";
import IdempotencyRecord from "../models/IdempotencyRecord";
import { hashContext } from "./hashContext";

export const IDEMPOTENCY_LEASE_MS = 30_000;
export const IDEMPOTENCY_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
export const MAX_IDEMPOTENCY_ACQUIRE_ATTEMPTS = 3;

export interface IdempotencyLease {
  recordId: mongoose.Types.ObjectId;
  key: string;
  ownerToken: string;
}

export type IdempotencyAcquireResult<T> =
  | { replayed: true; statusCode: number; body: T }
  | { replayed: false; lease: IdempotencyLease };

export interface IdempotencyErrorMessages {
  reuse?: string;
  inProgress?: string;
  leaseLost?: string;
}

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === 11000
  );
}

/**
 * Detects MongoDB's UnknownTransactionCommitResult label so callers retain the
 * in_progress idempotency lease when the commit outcome cannot be confirmed.
 */
export function isUnknownTransactionCommitResult(error: unknown): boolean {
  if (typeof error !== "object" || error === null) {
    return false;
  }
  const candidate = error as {
    errorLabels?: unknown;
    hasErrorLabel?: (label: string) => boolean;
  };
  if (typeof candidate.hasErrorLabel === "function") {
    try {
      if (candidate.hasErrorLabel("UnknownTransactionCommitResult")) {
        return true;
      }
    } catch {
      // Fall through to errorLabels array check.
    }
  }
  return (
    Array.isArray(candidate.errorLabels) &&
    candidate.errorLabels.includes("UnknownTransactionCommitResult")
  );
}

/**
 * Normalizes Mongoose documents into plain JSON-safe payloads matching HTTP wire serialization.
 */
export function serializeIdempotentResponse<T>(body: T): T {
  return JSON.parse(JSON.stringify(body)) as T;
}

/**
 * Reserves an atomic, owner-token-fenced per-user idempotency lease in IdempotencyRecord.
 * - Verifies requestHash BEFORE considering replay or expired-lease reclamation.
 * - Rejects reused keys with a differing payload hash (409 IDEMPOTENCY_KEY_REUSE).
 * - Replays completed matching requests.
 * - Rejects active concurrent matching leases (409 IDEMPOTENCY_REQUEST_IN_PROGRESS).
 * - Atomically reclaims expired matching leases via CAS and assigns a fresh ownerToken.
 * - Uses a bounded 3-attempt loop to handle delete/create and reclaim races safely.
 */
export async function acquireIdempotencyLease<T>(params: {
  userId: string;
  keyPrefix: string;
  clientRequestId?: string;
  payloadForHash: unknown;
  messages?: IdempotencyErrorMessages;
}): Promise<IdempotencyAcquireResult<T> | null> {
  const rawId = typeof params.clientRequestId === "string" ? params.clientRequestId.trim() : "";
  if (!rawId) {
    return null;
  }

  const leaseKey = `${params.keyPrefix}:${rawId}`;
  const requestHash = hashContext(params.payloadForHash);
  const reuseMessage =
    params.messages?.reuse ?? "Idempotency key reused for a different request payload";
  const inProgressMessage =
    params.messages?.inProgress ?? "An identical request is currently in progress";

  for (let attempt = 0; attempt < MAX_IDEMPOTENCY_ACQUIRE_ATTEMPTS; attempt += 1) {
    const now = new Date();
    const ownerToken = crypto.randomBytes(32).toString("hex");
    const lockedUntil = new Date(now.getTime() + IDEMPOTENCY_LEASE_MS);
    const expiresAt = new Date(now.getTime() + IDEMPOTENCY_RETENTION_MS);

    try {
      const created = await IdempotencyRecord.create({
        user: params.userId,
        key: leaseKey,
        requestHash,
        ownerToken,
        status: "in_progress",
        lockedUntil,
        expiresAt,
      });
      return {
        replayed: false,
        lease: {
          recordId: created._id as mongoose.Types.ObjectId,
          key: leaseKey,
          ownerToken,
        },
      };
    } catch (err: unknown) {
      if (!isDuplicateKeyError(err)) {
        throw err;
      }

      const existing = await IdempotencyRecord.findOne({
        user: params.userId,
        key: leaseKey,
      });
      if (!existing) {
        // Record was deleted between duplicate-key error and lookup; retry acquisition cleanly.
        continue;
      }

      // Always verify request hash BEFORE considering replay or expired-lease reclamation.
      if (existing.requestHash !== requestHash) {
        throw new AppError(reuseMessage, 409, true, "IDEMPOTENCY_KEY_REUSE");
      }

      if (existing.status === "completed") {
        if (existing.response?.body !== undefined) {
          return {
            replayed: true,
            statusCode: existing.response.statusCode || 200,
            body: existing.response.body as T,
          };
        }
        throw new AppError(
          "Stored idempotent response is missing",
          500,
          true,
          "IDEMPOTENCY_RESPONSE_MISSING"
        );
      }

      if (existing.status !== "in_progress") {
        throw new AppError(
          "Idempotency conflict while processing request",
          409,
          true,
          "IDEMPOTENCY_CONFLICT"
        );
      }

      const isExpired = !existing.lockedUntil || existing.lockedUntil <= now;
      if (!isExpired) {
        throw new AppError(inProgressMessage, 409, true, "IDEMPOTENCY_REQUEST_IN_PROGRESS");
      }

      // Atomic compare-and-set reclaim assigning a fresh ownership token without altering requestHash.
      const reclaimed = await IdempotencyRecord.findOneAndUpdate(
        {
          _id: existing._id,
          user: params.userId,
          key: leaseKey,
          status: "in_progress",
          requestHash,
          lockedUntil: existing.lockedUntil ?? null,
          ownerToken: existing.ownerToken ?? null,
        },
        {
          $set: {
            lockedUntil,
            ownerToken,
            expiresAt,
          },
        },
        { new: true }
      );

      if (reclaimed) {
        return {
          replayed: false,
          lease: {
            recordId: reclaimed._id as mongoose.Types.ObjectId,
            key: leaseKey,
            ownerToken,
          },
        };
      }

      // Re-check if the prior owner completed or deleted the request during our reclaim race.
      const afterCas = await IdempotencyRecord.findOne({
        user: params.userId,
        key: leaseKey,
      });
      if (!afterCas) {
        // Record was deleted between CAS failure and lookup; retry acquisition cleanly within bounds.
        continue;
      }
      if (afterCas.requestHash !== requestHash) {
        throw new AppError(reuseMessage, 409, true, "IDEMPOTENCY_KEY_REUSE");
      }
      if (afterCas.status === "completed" && afterCas.response?.body !== undefined) {
        return {
          replayed: true,
          statusCode: afterCas.response.statusCode || 200,
          body: afterCas.response.body as T,
        };
      }

      throw new AppError(inProgressMessage, 409, true, "IDEMPOTENCY_REQUEST_IN_PROGRESS");
    }
  }

  throw new AppError(
    "Idempotency conflict while processing request",
    409,
    true,
    "IDEMPOTENCY_CONFLICT"
  );
}

/**
 * Completes an idempotency lease ONLY if _id, user, key, status, and ownerToken match.
 * Supports optional ClientSession propagation for atomic multi-document transactions.
 */
export async function completeIdempotencyLease(params: {
  userId: string;
  lease: IdempotencyLease;
  statusCode: number;
  body: unknown;
  session?: mongoose.ClientSession;
  leaseLostMessage?: string;
}): Promise<void> {
  const result = await IdempotencyRecord.updateOne(
    {
      _id: params.lease.recordId,
      user: params.userId,
      key: params.lease.key,
      status: "in_progress",
      ownerToken: params.lease.ownerToken,
    },
    {
      $set: {
        status: "completed",
        lockedUntil: null,
        response: {
          statusCode: params.statusCode,
          body: serializeIdempotentResponse(params.body),
        },
      },
    },
    params.session ? { session: params.session } : {}
  );

  if (result.matchedCount !== 1) {
    throw new AppError(
      params.leaseLostMessage ?? "Idempotency ownership lost before request could commit",
      409,
      true,
      "IDEMPOTENCY_LEASE_LOST"
    );
  }
}

/**
 * Releases a failed in_progress lease ONLY if _id, user, key, status, and ownerToken match.
 */
export async function releaseIdempotencyLease(params: {
  userId: string;
  lease: IdempotencyLease;
}): Promise<void> {
  await IdempotencyRecord.deleteOne({
    _id: params.lease.recordId,
    user: params.userId,
    key: params.lease.key,
    status: "in_progress",
    ownerToken: params.lease.ownerToken,
  }).catch(() => undefined);
}
