import type { NutritionFood, MealImageFoodCandidate } from "../types";
import type { CatalogSnapshotPayload } from "../types/nutritionOutbox.types";

function roundSnapshotNumber(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Computes the exact same deterministic catalog fingerprint as the backend
 * `buildFoodCatalogFingerprint()` helper in `server/src/services/food.service.ts`.
 */
export function buildFoodCatalogFingerprint(food: {
  baseQuantity: number;
  baseUnit: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  servings?: Array<{ unit: string; quantity: number; equivalent: number }>;
}): string {
  const normalizedBaseUnit = (food.baseUnit || "").trim().toLowerCase();
  const servingsKey = Array.isArray(food.servings)
    ? food.servings
        .map(
          (s) =>
            `${(s.unit || "").trim().toLowerCase()}:${roundSnapshotNumber(s.quantity)}:${roundSnapshotNumber(s.equivalent)}`
        )
        .sort()
        .join(",")
    : "";

  return [
    "v1",
    roundSnapshotNumber(food.baseQuantity),
    normalizedBaseUnit,
    roundSnapshotNumber(food.calories),
    roundSnapshotNumber(food.protein),
    roundSnapshotNumber(food.carbs),
    roundSnapshotNumber(food.fat),
    servingsKey,
  ].join("|");
}

export function candidateFoodToCatalogSnapshot(
  food: MealImageFoodCandidate["food"]
): CatalogSnapshotPayload {
  const base = {
    baseQuantity: food.baseQuantity,
    baseUnit: food.baseUnit,
    calories: food.perBaseNutrition.calories,
    protein: food.perBaseNutrition.protein,
    carbs: food.perBaseNutrition.carbs,
    fat: food.perBaseNutrition.fat,
    servings: Array.isArray(food.servings) ? food.servings : [],
  };

  return {
    fingerprint: buildFoodCatalogFingerprint(base),
    foodName: food.name,
    ...base,
  };
}

export function nutritionFoodToCatalogSnapshot(food: NutritionFood): CatalogSnapshotPayload {
  const base = {
    baseQuantity: food.baseQuantity,
    baseUnit: food.baseUnit,
    calories: food.calories,
    protein: food.protein,
    carbs: food.carbs,
    fat: food.fat,
    servings: Array.isArray(food.servings) ? food.servings : [],
  };

  return {
    fingerprint: buildFoodCatalogFingerprint(base),
    foodName: food.name,
    ...base,
  };
}
