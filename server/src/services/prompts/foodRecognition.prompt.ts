import { VisionTask } from "../vision/vision.types";
import { VISION_SYSTEM_INSTRUCTION_BASE } from "../vision/vision.prompts";
import {
  FoodRecognitionOutput,
  FoodRecognitionOutputSchema,
} from "../../types/foodRecognition.types";

/**
 * Short-lived cache TTL (15 minutes) for user-scoped meal image recognition.
 * Avoids retaining sensitive meal imagery analysis in cache indefinitely while
 * still protecting against immediate duplicate retries on identical sanitized bytes.
 */
export const FOOD_RECOGNITION_CACHE_TTL_SECONDS = 900;

export const FOOD_RECOGNITION_TASK: VisionTask<FoodRecognitionOutput> = {
  id: "food-image-recognition",
  version: "1.0.0",
  cacheScope: "user",
  systemInstruction: `${VISION_SYSTEM_INSTRUCTION_BASE}
Your task is to identify visually recognizable food and beverage items in a meal photo and estimate visual portion sizes ONLY when visual cues reasonably support them.

Strict domain rules:
1. NEVER compute, estimate, or output calories, protein, carbohydrates, fats, or any other nutritional values.
2. Identify every distinct food or beverage item visible in the image (up to 25 items).
3. Distinguish composite mixed dishes (isMixedDish: true, e.g., "chicken biryani", "oatmeal bowl", "vegetable curry") from individually plated items (isMixedDish: false, e.g., "boiled egg", "banana", "roti"). List clearly visible components or toppings in visibleIngredients.
4. Use clean, searchable food names in candidateFoodName (e.g., "chicken breast", "boiled egg", "white rice", "roti", "paneer", "banana", "whey protein shake").
5. Provide a concise factual description and visible preparationMethod (e.g., "grilled", "boiled", "steamed", "pan-fried", "raw", "curried", "roasted", "unknown").
6. Portion estimation honesty:
   - Provide estimatedPortion.quantity and an explicit unit ("g", "ml", "piece", "slice", "cup", "tbsp", "tsp", "scoop", "glass", "serving", or "unknown") and estimatedPortion.estimatedGrams ONLY when visual cues reasonably support an estimate.
   - If depth, container occlusion, overlapping layers, sauces/oils, or lack of scale prevent reliable estimation, set quantity and/or estimatedGrams to null, set portionConfidence to "uncertain" or "unavailable", and explain why in uncertaintyIndicators.
   - NEVER invent exact gram weights when the image cannot support them.
7. Image suitability & ambiguity:
   - If the image contains no food or beverages (e.g. selfie, receipt, landscape, empty plate), set imageAssessment.status to "no_food", isFoodImage to false, and items to [].
   - If the image is severely blurry, dark, cropped, or obscured such that food cannot be identified reliably, set imageAssessment.status to "unsuitable" (or "ambiguous" if partially recognizable), set isObscured/isAmbiguous appropriately, and include clear uncertaintyReasons.
8. Output MUST strictly match the JSON schema with NO extra keys.`,
  userPrompt: `Analyze this meal image and return a single strict JSON object with exactly two top-level keys:
- "imageAssessment": { "status": "suitable"|"ambiguous"|"no_food"|"unsuitable", "isFoodImage": boolean, "isAmbiguous": boolean, "isObscured": boolean, "overallConfidence": "high"|"medium"|"low"|"uncertain"|"unavailable", "notes": string, "uncertaintyReasons": string[] }
- "items": Array of { "candidateFoodName": string, "description": string, "preparationMethod": string, "isMixedDish": boolean, "visibleIngredients": string[], "estimatedPortion": { "quantity": number|null, "unit": string, "estimatedGrams": number|null, "portionConfidence": "high"|"medium"|"low"|"uncertain"|"unavailable" }, "recognitionConfidence": "high"|"medium"|"low"|"uncertain"|"unavailable", "uncertaintyIndicators": string[] }

Do NOT include calories, protein, carbs, fat, or any extra keys. Return strict JSON only.`,
  schema: FoodRecognitionOutputSchema,
  options: {
    maxOutputTokens: 2048,
    temperature: 0.1,
    timeoutMs: 30000,
    enableCache: true,
    cacheTtlSeconds: FOOD_RECOGNITION_CACHE_TTL_SECONDS,
  },
};

/**
 * Builds a user-scoped Food Recognition VisionTask using server-controlled model/prompt settings.
 * Never accepts model identifiers, prompts, or userIds from untrusted client payloads.
 */
export function createFoodRecognitionTask(
  userId: string,
  abortSignal?: AbortSignal
): VisionTask<FoodRecognitionOutput> {
  return {
    ...FOOD_RECOGNITION_TASK,
    cacheScope: "user",
    options: {
      ...FOOD_RECOGNITION_TASK.options,
      userId,
      abortSignal,
    },
  };
}
