import type { DeterministicMacroPreview, NutritionEntry } from "../types";
import type {
  EditableMealItem,
  MealTemplate,
  MealTemplateEditorInitial,
  RecentMeal,
} from "../types/mealTemplate.types";
import { computeCandidateMacroPreview, isMeasurementUnit } from "./nutritionPreview";

let nextLocalItemId = 1;
export function createLocalMealItemId(): string {
  nextLocalItemId += 1;
  return `meal-item-${nextLocalItemId}`;
}

export function roundQuantity(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Scales a meal item quantity safely by a factor.
 * Measurement units (g, kg, ml, l, etc.) scale smoothly to 2 decimal places.
 * Count-based units (piece, egg, roti, etc.) only scale when the result is a whole integer.
 */
export function scaleMealItemQuantity(
  baseQuantity: number,
  unit: string,
  factor: number
): { quantity: number | null; warning: string | null } {
  if (!Number.isFinite(baseQuantity) || baseQuantity <= 0 || !Number.isFinite(factor) || factor <= 0) {
    return { quantity: null, warning: "Enter a positive quantity before scaling." };
  }

  const raw = baseQuantity * factor;
  if (raw > 10000) {
    return { quantity: null, warning: "Scaled quantity exceeds 10,000 limit." };
  }

  if (isMeasurementUnit(unit)) {
    const rounded = roundQuantity(raw);
    return { quantity: rounded > 0 ? rounded : null, warning: null };
  }

  const nearInt = Math.round(raw);
  if (Math.abs(raw - nearInt) > 1e-6 || nearInt < 1) {
    return {
      quantity: null,
      warning: `"${unit}" requires a whole number — adjust manually instead of scaling ×${factor}.`,
    };
  }

  return { quantity: nearInt, warning: null };
}

export interface QuickLogPreviewResult {
  perItem: Array<{
    localId: string;
    preview: DeterministicMacroPreview | null;
    error: string | null;
  }>;
  totals: DeterministicMacroPreview | null;
  knownTotals: DeterministicMacroPreview;
  unavailableCount: number;
  invalidCount: number;
  canSubmit: boolean;
}

/**
 * Computes deterministic macro previews for every item in a template or recent meal
 * strictly from stored catalog food nutrition metadata (reusing computeCandidateMacroPreview).
 * Never treats unavailable/unknown items as zero in `totals`.
 */
export function computeMealItemsPreview(items: EditableMealItem[]): QuickLogPreviewResult {
  let knownCalories = 0;
  let knownProtein = 0;
  let knownCarbs = 0;
  let knownFat = 0;
  let unavailableCount = 0;
  let invalidCount = 0;

  const perItem = items.map((item) => {
    if (item.availability === "unavailable_food" || !item.food) {
      unavailableCount += 1;
      return {
        localId: item.localId,
        preview: null,
        error: item.unavailableReason || "Food is no longer available in the catalog.",
      };
    }

    const result = computeCandidateMacroPreview(item.food, item.quantity, item.unit);
    if (!result.preview || result.error) {
      invalidCount += 1;
      return {
        localId: item.localId,
        preview: null,
        error: result.error || "Invalid quantity or incompatible unit.",
      };
    }

    knownCalories += result.preview.calories;
    knownProtein += result.preview.protein;
    knownCarbs += result.preview.carbs;
    knownFat += result.preview.fat;
    return {
      localId: item.localId,
      preview: result.preview,
      error: null,
    };
  });

  const knownTotals: DeterministicMacroPreview = {
    calories: knownCalories,
    protein: knownProtein,
    carbs: knownCarbs,
    fat: knownFat,
  };

  const hasIssues = unavailableCount > 0 || invalidCount > 0;
  return {
    perItem,
    totals: items.length > 0 && !hasIssues ? knownTotals : null,
    knownTotals,
    unavailableCount,
    invalidCount,
    canSubmit: items.length > 0 && !hasIssues,
  };
}

export function buildEditableItemsFromTemplate(template: MealTemplate): EditableMealItem[] {
  return template.items.map((item) => ({
    localId: createLocalMealItemId(),
    foodId: item.foodId,
    foodName: item.foodName,
    quantity: item.quantity,
    unit: item.unit,
    baseQuantityRef: item.quantity,
    availability: item.availability,
    unavailableReason: item.unavailableReason,
    food: item.food,
  }));
}

export function buildEditableItemsFromRecentMeal(meal: RecentMeal): EditableMealItem[] {
  return meal.items.map((item) => ({
    localId: createLocalMealItemId(),
    foodId: item.foodId,
    foodName: item.foodName,
    quantity: item.quantity,
    unit: item.unit,
    baseQuantityRef: item.quantity,
    availability: item.availability,
    unavailableReason: item.unavailableReason,
    food: item.food,
  }));
}

export function buildEditorInitialFromTemplate(template: MealTemplate): MealTemplateEditorInitial {
  return {
    mode: "edit",
    templateId: template.id,
    name: template.name,
    category: template.category,
    isFavorite: template.isFavorite,
    items: buildEditableItemsFromTemplate(template),
  };
}

export function buildEditorInitialFromRecentMeal(meal: RecentMeal): MealTemplateEditorInitial {
  return {
    mode: "create",
    name: meal.items.length === 1 ? meal.items[0].foodName : meal.label,
    category: meal.mealCategory ?? "other",
    isFavorite: false,
    items: buildEditableItemsFromRecentMeal(meal),
  };
}

export function buildEditorInitialFromEntry(entry: NutritionEntry): MealTemplateEditorInitial {
  const withMeta = entry as NutritionEntry & {
    foodId?: string;
    mealCategory?: MealTemplate["category"];
  };
  return {
    mode: "create",
    name: entry.foodName,
    category: withMeta.mealCategory ?? "other",
    isFavorite: false,
    items: [
      {
        localId: createLocalMealItemId(),
        foodId: withMeta.foodId ?? null,
        foodName: entry.foodName,
        quantity: entry.quantity,
        unit: entry.unit,
        baseQuantityRef: entry.quantity,
        availability: "available",
        unavailableReason: null,
        food: null,
      },
    ],
  };
}

export function generateClientRequestId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `req-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Reuses the current idempotency key when retrying an identical payload, and
 * rotates to a fresh key whenever the user edits the request after a prior attempt.
 */
export function resolveSubmissionClientRequestId(params: {
  currentId: string;
  previousSignature: string | null;
  nextSignature: string;
}): { clientRequestId: string; nextSignature: string; rotated: boolean } {
  if (params.previousSignature !== null && params.previousSignature !== params.nextSignature) {
    return {
      clientRequestId: generateClientRequestId(),
      nextSignature: params.nextSignature,
      rotated: true,
    };
  }
  return {
    clientRequestId: params.currentId,
    nextSignature: params.nextSignature,
    rotated: false,
  };
}
