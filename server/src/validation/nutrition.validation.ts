import { z } from "zod";

export const nutritionEntrySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date format. Expected YYYY-MM-DD"),
  foodName: z.string().trim().min(1).max(200),
  quantity: z.number().positive().max(10000),
  unit: z.string().trim().min(1).max(20),
});

export const createNutritionEntrySchema = {
  body: nutritionEntrySchema,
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
