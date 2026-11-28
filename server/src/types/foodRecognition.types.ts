import { z } from "zod";
import {
  boundedNumber,
  ConfidenceLevelEnum,
} from "../services/vision/vision.schemas";

export const ImageSuitabilityStatusEnum = z.enum([
  "suitable",
  "ambiguous",
  "no_food",
  "unsuitable",
]);

export type ImageSuitabilityStatus = z.infer<typeof ImageSuitabilityStatusEnum>;

/**
 * Strict schema for a single visually recognized food item.
 * Rejects unexpected fields (including any model-supplied calories or macros).
 */
export const FoodRecognitionItemSchema = z
  .object({
    candidateFoodName: z
      .string()
      .trim()
      .min(1, "candidateFoodName cannot be empty")
      .max(120),
    description: z
      .string()
      .trim()
      .min(1, "description cannot be empty")
      .max(300),
    preparationMethod: z
      .string()
      .trim()
      .min(1, "preparationMethod cannot be empty")
      .max(120),
    isMixedDish: z.boolean(),
    visibleIngredients: z
      .array(z.string().trim().min(1).max(80))
      .max(20),
    estimatedPortion: z
      .object({
        quantity: boundedNumber(0.01, 10000).nullable(),
        unit: z.string().trim().min(1).max(30),
        estimatedGrams: boundedNumber(0.1, 10000).nullable(),
        portionConfidence: ConfidenceLevelEnum,
      })
      .strict(),
    recognitionConfidence: ConfidenceLevelEnum,
    uncertaintyIndicators: z
      .array(z.string().trim().min(1).max(200))
      .max(10),
  })
  .strict();

export type FoodRecognitionItem = z.infer<typeof FoodRecognitionItemSchema>;

/**
 * Strict top-level Vision output schema for M4.2.4 meal image recognition.
 * Explicitly models image suitability, ambiguity, uncertainty, and recognized items.
 */
export const FoodRecognitionOutputSchema = z
  .object({
    imageAssessment: z
      .object({
        status: ImageSuitabilityStatusEnum,
        isFoodImage: z.boolean(),
        isAmbiguous: z.boolean(),
        isObscured: z.boolean(),
        overallConfidence: ConfidenceLevelEnum,
        notes: z.string().trim().max(400),
        uncertaintyReasons: z
          .array(z.string().trim().min(1).max(200))
          .max(10),
      })
      .strict(),
    items: z.array(FoodRecognitionItemSchema).max(25),
  })
  .strict();

export type FoodRecognitionOutput = z.infer<typeof FoodRecognitionOutputSchema>;

export interface FoodServingOptionDTO {
  unit: string;
  quantity: number;
  equivalent: number;
}

export interface DeterministicNutritionPreviewDTO {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
}

export interface MatchedFoodCandidateDTO {
  food: {
    _id: string;
    name: string;
    aliases: string[];
    category: string;
    baseQuantity: number;
    baseUnit: string;
    servings: FoodServingOptionDTO[];
    perBaseNutrition: DeterministicNutritionPreviewDTO;
  };
  matchScore: number;
  matchConfidence: "high" | "medium" | "low";
  effectiveQuantity: number | null;
  effectiveUnit: string | null;
  preview: DeterministicNutritionPreviewDTO | null;
}

export type PortionEstimationStatus = "estimated" | "uncertain" | "unavailable";

export interface MealImageProposalDTO {
  id: string;
  extractedFood: string;
  description: string;
  preparationMethod: string;
  isMixedDish: boolean;
  visibleIngredients: string[];
  quantity: number | null;
  unit: string;
  estimatedGrams: number | null;
  portionConfidence: z.infer<typeof ConfidenceLevelEnum>;
  recognitionConfidence: z.infer<typeof ConfidenceLevelEnum>;
  uncertaintyIndicators: string[];
  portionStatus: PortionEstimationStatus;
  candidates: MatchedFoodCandidateDTO[];
  selectedCandidateId: string | null;
  requiresReview: boolean;
  status: "matched" | "ambiguous" | "not_found";
}

export type MealImageAnalysisOverallStatus =
  | "matched"
  | "needs_review"
  | "ambiguous"
  | "no_food"
  | "unsuitable";

export interface MealImageAnalysisSummaryDTO {
  totalCalories: number;
  totalProtein: number;
  totalCarbs: number;
  totalFat: number;
  confirmedTotals: DeterministicNutritionPreviewDTO;
  estimatedTotals: DeterministicNutritionPreviewDTO;
  itemCount: number;
  matchedCount: number;
  confirmedCount: number;
  estimatedCount: number;
  unresolvedCount: number;
  reviewRequiredCount: number;
  isPartial: boolean;
}

export interface MealImageAnalysisResponseDTO {
  status: MealImageAnalysisOverallStatus;
  imageAssessment: FoodRecognitionOutput["imageAssessment"];
  proposals: MealImageProposalDTO[];
  summary: MealImageAnalysisSummaryDTO;
  disclaimer: string;
  metadata: {
    taskId: string;
    taskVersion: string;
    modelName: string;
    cached: boolean;
    latencyMs: number;
  };
}
