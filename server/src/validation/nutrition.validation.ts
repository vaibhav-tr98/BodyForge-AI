import mongoose from "mongoose";
import { z } from "zod";
import { MEAL_CATEGORIES } from "../models/MealTemplate";

const optionalObjectIdSchema = z
  .string()
  .refine((val) => mongoose.isObjectIdOrHexString(val), {
    message: "Invalid food identifier",
  })
  .optional();

export const catalogSnapshotSchema = z
  .object({
    fingerprint: z.string().trim().min(1).max(500).optional(),
    foodName: z.string().trim().min(1).max(200).optional(),
    baseQuantity: z.number().finite().positive().max(10000).optional(),
    baseUnit: z.string().trim().min(1).max(20).optional(),
    calories: z.number().finite().min(0).max(20000).optional(),
    protein: z.number().finite().min(0).max(5000).optional(),
    carbs: z.number().finite().min(0).max(5000).optional(),
    fat: z.number().finite().min(0).max(5000).optional(),
    servings: z
      .array(
        z.object({
          unit: z.string().trim().min(1).max(30),
          quantity: z.number().finite().positive().max(10000),
          equivalent: z.number().finite().positive().max(10000),
        })
      )
      .max(20)
      .optional(),
  })
  .strict();

export const nutritionEntrySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date format. Expected YYYY-MM-DD"),
  foodName: z.string().trim().min(1).max(200),
  quantity: z.number().positive().max(10000),
  unit: z.string().trim().min(1).max(20),
});

export const idempotencyKeySchema = z
  .string()
  .trim()
  .min(8, "Idempotency key must be at least 8 characters")
  .max(100, "Idempotency key must be 100 characters or fewer");

export const createNutritionEntrySchema = {
  body: nutritionEntrySchema.extend({
    foodId: optionalObjectIdSchema,
    mealCategory: z.enum(MEAL_CATEGORIES).optional(),
    clientRequestId: idempotencyKeySchema.optional(),
    catalogSnapshot: catalogSnapshotSchema.optional(),
  }),
};

export const updateNutritionEntrySchema = {
  body: nutritionEntrySchema.partial(),
  params: z.object({
    id: z.string().min(1, "Entry ID is required"),
  }),
};

export const getNutritionByDateSchema = {
  query: z.object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date format. Expected YYYY-MM-DD"),
  }),
};

export const getNutritionHistorySchema = {
  query: z.object({
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid startDate format. Expected YYYY-MM-DD").optional(),
    endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid endDate format. Expected YYYY-MM-DD").optional(),
    days: z.coerce.number().int().min(1).max(90).optional(),
    timezone: z.string().max(100).optional(),
  }),
};

export const MAX_FOOD_SEARCH_QUERY_LENGTH = 120;

export const searchFoodsSchema = {
  query: z.object({
    q: z
      .string({
        error: "Search query parameter 'q' must be a string",
      })
      .trim()
      .max(
        MAX_FOOD_SEARCH_QUERY_LENGTH,
        `Search query must be at most ${MAX_FOOD_SEARCH_QUERY_LENGTH} characters`
      )
      .optional()
      .default(""),
  }),
};

export const analyzeLogSchema = {
  body: z.object({
    text: z.string().trim().min(2, "Text must be at least 2 characters").max(500, "Text must be at most 500 characters"),
  }),
};

export const updateDayTrackingStatusSchema = {
  body: z.object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date format. Expected YYYY-MM-DD"),
    trackingStatus: z.enum(["complete", "partial", "unknown"]),
  }),
};
