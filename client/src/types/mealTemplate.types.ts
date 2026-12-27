import type { DeterministicMacroPreview, MealImageFoodCandidate, NutritionEntry } from "./index";
import type { CatalogSnapshotPayload } from "./nutritionOutbox.types";

export const MEAL_CATEGORIES = [
  "breakfast",
  "lunch",
  "dinner",
  "snack",
  "pre_workout",
  "post_workout",
  "other",
] as const;

export type MealCategory = (typeof MEAL_CATEGORIES)[number];

export const MEAL_CATEGORY_LABELS: Record<MealCategory, string> = {
  breakfast: "Breakfast",
  lunch: "Lunch",
  dinner: "Dinner",
  snack: "Snack",
  pre_workout: "Pre-workout",
  post_workout: "Post-workout",
  other: "Other",
};

export type MealItemAvailability =
  | "available"
  | "unavailable_food"
  | "incompatible_unit";

export interface ResolvedMealItem {
  foodId: string | null;
  foodName: string;
  quantity: number;
  unit: string;
  availability: MealItemAvailability;
  unavailableReason: string | null;
  food: MealImageFoodCandidate["food"] | null;
  preview: DeterministicMacroPreview | null;
}

export interface MealTemplate {
  id: string;
  name: string;
  category: MealCategory;
  isFavorite: boolean;
  items: ResolvedMealItem[];
  totals: DeterministicMacroPreview | null;
  knownTotals: DeterministicMacroPreview;
  unavailableCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface MealTemplateListResponse {
  templates: MealTemplate[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface RecentMealItem extends ResolvedMealItem {
  loggedMacros: DeterministicMacroPreview;
}

export interface RecentMeal {
  id: string;
  date: string;
  mealGroupId: string | null;
  mealCategory: MealCategory | null;
  label: string;
  items: RecentMealItem[];
  loggedTotals: DeterministicMacroPreview;
  unavailableCount: number;
  lastLoggedAt: string;
}

export interface MealItemInput {
  foodId?: string;
  foodName?: string;
  quantity: number;
  unit: string;
  catalogSnapshot?: CatalogSnapshotPayload;
}

export interface CreateMealTemplateRequest {
  name: string;
  category?: MealCategory;
  isFavorite?: boolean;
  items: MealItemInput[];
}

export interface UpdateMealTemplateRequest {
  name?: string;
  category?: MealCategory;
  isFavorite?: boolean;
  items?: MealItemInput[];
}

export interface QuickLogMealRequest {
  date: string;
  mealCategory?: MealCategory;
  clientRequestId?: string;
  items: MealItemInput[];
}

export interface QuickLogMealResponse {
  mealGroupId: string;
  date: string;
  mealCategory: MealCategory | null;
  entries: NutritionEntry[];
  totals: DeterministicMacroPreview;
}

export interface EditableMealItem {
  localId: string;
  foodId: string | null;
  foodName: string;
  quantity: number;
  unit: string;
  baseQuantityRef: number;
  availability: MealItemAvailability;
  unavailableReason: string | null;
  food: MealImageFoodCandidate["food"] | null;
}

export interface MealTemplateEditorInitial {
  mode: "create" | "edit";
  templateId?: string;
  name: string;
  category: MealCategory;
  isFavorite: boolean;
  items: EditableMealItem[];
}
