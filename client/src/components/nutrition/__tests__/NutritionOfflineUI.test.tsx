import { renderToStaticMarkup } from "react-dom/server";
import NutritionOutboxPanel from "../NutritionOutboxPanel";
import NutritionConflictReviewModal from "../NutritionConflictReviewModal";
import type { NutritionOutboxRecord, NutritionOutboxSnapshot } from "../../../types/nutritionOutbox.types";

let mockSnapshot: NutritionOutboxSnapshot;
let mockIsOnline = false;

jest.mock("../../../hooks/useOnlineStatus", () => ({
  useOnlineStatus: () => mockIsOnline,
}));

jest.mock("../../../services/api", () => ({
  getErrorMessage: (err: unknown) => (err instanceof Error ? err.message : "Request failed"),
}));

jest.mock("../../../services/nutrition.service", () => ({
  searchFoods: jest.fn(),
  createNutritionEntry: jest.fn(),
}));

jest.mock("../../../services/mealTemplate.service", () => ({
  quickLogMeal: jest.fn(),
}));

jest.mock("../../../hooks/useBackOverlay", () => ({
  useBackOverlay: jest.fn(),
}));

jest.mock("../../../lib/nutritionOfflineCache", () => ({
  searchCachedFoodsForUser: jest.fn(async () => []),
}));

jest.mock("../../../lib/nutritionOutbox", () => ({
  useNutritionOutbox: () => mockSnapshot,
  flushNutritionOutbox: jest.fn(),
  retryOutboxItem: jest.fn(),
  discardOutboxItem: jest.fn(),
  resolveAndResubmitOutboxItem: jest.fn(),
}));

describe("NutritionOutboxPanel & NutritionConflictReviewModal", () => {
  const conflictRecord: NutritionOutboxRecord = {
    id: "ob-conflict-1",
    userId: "user-a",
    schemaVersion: 1,
    operation: "create_entry",
    clientRequestId: "conflict-req-0001",
    createdAt: 1700000000000,
    date: "2026-12-20",
    timezone: "UTC",
    status: "needs_review",
    attemptCount: 1,
    lastAttemptAt: 1700000001000,
    nextRetryAt: null,
    leaseOwner: null,
    leaseExpiresAt: null,
    lastErrorCode: "FOOD_CATALOG_CHANGED",
    lastErrorMessage: "Catalog nutrition changed.",
    conflicts: [
      {
        itemIndex: 0,
        foodId: "f-chicken",
        foodName: "Chicken Breast",
        reason: "catalog_changed",
        message: "Catalog nutrition or unit metadata changed for Chicken Breast.",
        expectedSnapshot: {
          fingerprint: "v1|100|g|150|31|0|3.6|",
          foodName: "Chicken Breast",
          baseQuantity: 100,
          baseUnit: "g",
          calories: 150,
          protein: 31,
          carbs: 0,
          fat: 3.6,
        },
        currentFood: {
          _id: "f-chicken",
          name: "Chicken Breast",
          baseQuantity: 100,
          baseUnit: "g",
          servings: [],
          perBaseNutrition: { calories: 165, protein: 31, carbs: 0, fat: 3.6 },
          fingerprint: "v1|100|g|165|31|0|3.6|",
        },
      },
    ],
    syncedAt: null,
    serverMealGroupId: null,
    serverEntryIds: [],
    payload: {
      item: {
        foodId: "f-chicken",
        foodName: "Chicken Breast",
        quantity: 200,
        unit: "g",
        previewMacros: { calories: 300, protein: 62, carbs: 0, fat: 7 },
      },
    },
  };

  const groupedMealRecord: NutritionOutboxRecord = {
    id: "ob-meal-1",
    userId: "user-a",
    schemaVersion: 1,
    operation: "quick_log_meal",
    clientRequestId: "meal-req-0001",
    createdAt: 1700000002000,
    date: "2026-12-20",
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
    payload: {
      label: "Post-workout meal",
      mealCategory: "post_workout",
      items: [
        { foodId: "f1", foodName: "Chicken Breast", quantity: 200, unit: "g" },
        { foodId: "f2", foodName: "White Rice", quantity: 150, unit: "g" },
      ],
      previewTotals: { calories: 525, protein: 66, carbs: 42, fat: 7 },
    },
  };

  beforeEach(() => {
    mockIsOnline = false;
    mockSnapshot = {
      userId: "user-a",
      canSync: false,
      isSyncing: false,
      authRequired: true,
      records: [groupedMealRecord, conflictRecord],
      pendingCount: 1,
      retryWaitCount: 0,
      needsReviewCount: 1,
    };
  });

  it("renders grouped pending meal, auth paused banner, and conflict actions clearly", () => {
    const html = renderToStaticMarkup(
      <NutritionOutboxPanel selectedDate="2026-12-20" onReviewItem={jest.fn()} />
    );

    expect(html).toContain("Authentication required");
    expect(html).toContain("Meal Group · 2 items");
    expect(html).toContain("Saved locally — waiting for network");
    expect(html).toContain("Post-workout meal");
    expect(html).toContain("Needs your attention");
    expect(html).toContain("Review &amp; Fix");
    expect(html).toContain("~525 kcal");
  });

  it("renders old vs current catalog values and blocks submit until conflict is resolved", () => {
    const html = renderToStaticMarkup(
      <NutritionConflictReviewModal record={conflictRecord} onClose={jest.fn()} />
    );

    expect(html).toContain("Saved Offline (Old)");
    expect(html).toContain("150 kcal");
    expect(html).toContain("Current Catalog");
    expect(html).toContain("165 kcal");
    expect(html).toContain("Confirm Updated Values");
    expect(html).toContain("2026-12-20");
    expect(html).toContain('disabled=""');
  });
});
