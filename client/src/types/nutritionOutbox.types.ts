import type { DeterministicMacroPreview, MealImageFoodCandidate } from "./index";
import type { MealCategory } from "./mealTemplate.types";

export const NUTRITION_OUTBOX_SCHEMA_VERSION = 1 as const;
export const COMPLETED_OUTBOX_RETENTION_MS = 24 * 60 * 60 * 1000; // 24 hours
export const MAX_COMPLETED_OUTBOX_RECORDS = 50;

export type NutritionOutboxStatus =
  | "queued"
  | "syncing"
  | "retry_wait"
  | "needs_review"
  | "synced";

export type NutritionOutboxOperation = "create_entry" | "quick_log_meal";

export interface CatalogSnapshotPayload {
  fingerprint: string;
  foodName: string;
  baseQuantity: number;
  baseUnit: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  servings?: Array<{ unit: string; quantity: number; equivalent: number }>;
}

export interface CreateEntryOutboxItem {
  foodId?: string;
  foodName: string;
  quantity: number;
  unit: string;
  mealCategory?: MealCategory;
  catalogSnapshot?: CatalogSnapshotPayload;
  previewMacros?: DeterministicMacroPreview | null;
}

export interface QuickLogOutboxItem {
  foodId?: string;
  foodName: string;
  quantity: number;
  unit: string;
  catalogSnapshot?: CatalogSnapshotPayload;
  previewMacros?: DeterministicMacroPreview | null;
}

export interface OutboxConflictDetail {
  itemIndex: number;
  foodId: string | null;
  foodName: string;
  reason: "unavailable_food" | "catalog_changed" | "incompatible_unit" | "invalid_request";
  message: string;
  expectedSnapshot: CatalogSnapshotPayload | null;
  currentFood: (MealImageFoodCandidate["food"] & { fingerprint?: string }) | null;
}

export interface NutritionOutboxCreateEntryPayload {
  item: CreateEntryOutboxItem;
}

export interface NutritionOutboxQuickLogPayload {
  label: string;
  mealCategory?: MealCategory;
  items: QuickLogOutboxItem[];
  previewTotals?: DeterministicMacroPreview | null;
}

export type NutritionOutboxRecord = {
  id: string;
  userId: string;
  schemaVersion: typeof NUTRITION_OUTBOX_SCHEMA_VERSION;
  clientRequestId: string;
  createdAt: number;
  date: string; // Intended YYYY-MM-DD logging date
  timezone: string;
  status: NutritionOutboxStatus;
  attemptCount: number;
  lastAttemptAt: number | null;
  nextRetryAt: number | null;
  leaseOwner: string | null;
  leaseToken?: string | null;
  leaseExpiresAt: number | null;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
  conflicts: OutboxConflictDetail[];
  syncedAt: number | null;
  serverMealGroupId: string | null;
  serverEntryIds: string[];
} & (
  | {
      operation: "create_entry";
      payload: NutritionOutboxCreateEntryPayload;
    }
  | {
      operation: "quick_log_meal";
      payload: NutritionOutboxQuickLogPayload;
    }
);

export interface NutritionOutboxSnapshot {
  userId: string | null;
  canSync: boolean;
  isSyncing: boolean;
  authRequired: boolean;
  records: NutritionOutboxRecord[];
  pendingCount: number;
  retryWaitCount: number;
  needsReviewCount: number;
}
