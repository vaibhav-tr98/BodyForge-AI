import type { NutritionTrackingStatus } from "../models/NutritionDayStatus";

export const INCOMPLETE_NUTRITION_NOTICE =
  "Your logged food intake is currently incomplete or unconfirmed. I cannot accurately assess your full-day calorie intake yet.";

export interface NutritionAnalysisDTO {
  summary: string;
  positives: string[];
  attention: string[];
  nextAction: string;
}

export interface NutritionAnalysisContext {
  date: string;
  caloriesConsumed: number;
  calorieTarget: number | null;
  caloriePercentage: number | null;

  proteinConsumed: number;
  proteinTarget: number | null;
  proteinPercentage: number | null;

  carbsConsumed: number;
  fatConsumed: number;

  fitnessGoal: string | null;
  nutritionStatus: string | null; // e.g., "below_target", "target_reached", "above_target"

  trackingStatus: NutritionTrackingStatus;
  isDayComplete: boolean;
  loggedEntryCount?: number | null;
  valuesAreEstimates: boolean;
  targetsAreEstimates: boolean;

  workoutRecommendationName: string | null;
}
