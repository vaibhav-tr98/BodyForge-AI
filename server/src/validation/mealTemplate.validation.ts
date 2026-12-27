import mongoose from "mongoose";
import { z } from "zod";
import {
  MAX_MEAL_TEMPLATE_ITEMS,
  MAX_MEAL_TEMPLATE_QUANTITY,
  MEAL_CATEGORIES,
} from "../models/MealTemplate";
import { catalogSnapshotSchema } from "./nutrition.validation";

const objectIdSchema = z
  .string({ message: "Invalid identifier" })
  .refine((val) => mongoose.isObjectIdOrHexString(val), {
    message: "Invalid identifier",
  });

const dateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date format. Expected YYYY-MM-DD");

export const mealTemplateItemInputSchema = z
  .object({
    foodId: objectIdSchema.optional(),
    foodName: z.string().trim().min(1).max(200).optional(),
    quantity: z
      .number({ message: "Quantity must be a number" })
      .finite("Quantity must be finite")
      .positive("Quantity must be greater than 0")
      .max(MAX_MEAL_TEMPLATE_QUANTITY, `Quantity cannot exceed ${MAX_MEAL_TEMPLATE_QUANTITY}`),
    unit: z.string().trim().min(1, "Unit is required").max(20, "Unit must be 20 characters or fewer"),
    catalogSnapshot: catalogSnapshotSchema.optional(),
  })
  .strict()
  .refine((item) => Boolean(item.foodId || item.foodName), {
    message: "Each meal item must specify foodId or foodName",
  });

export const mealTemplateIdParamSchema = {
  params: z
    .object({
      id: objectIdSchema,
    })
    .strict(),
};

export const listMealTemplatesSchema = {
  query: z.object({
    favoritesOnly: z.enum(["true", "false"]).optional(),
    category: z.enum(MEAL_CATEGORIES).optional(),
    page: z.coerce.number().int().min(1).max(1000).optional().default(1),
    limit: z.coerce.number().int().min(1).max(50).optional().default(20),
  }),
};

export const createMealTemplateSchema = {
  body: z
    .object({
      name: z
        .string()
        .trim()
        .min(1, "Template name is required")
        .max(100, "Template name must be 100 characters or fewer"),
      category: z.enum(MEAL_CATEGORIES).optional().default("other"),
      isFavorite: z.boolean().optional().default(false),
      items: z
        .array(mealTemplateItemInputSchema)
        .min(1, "Meal template must contain at least one food item")
        .max(MAX_MEAL_TEMPLATE_ITEMS, `Maximum of ${MAX_MEAL_TEMPLATE_ITEMS} items allowed`),
    })
    .strict(),
};

export const updateMealTemplateSchema = {
  params: z
    .object({
      id: objectIdSchema,
    })
    .strict(),
  body: z
    .object({
      name: z
        .string()
        .trim()
        .min(1, "Template name is required")
        .max(100, "Template name must be 100 characters or fewer")
        .optional(),
      category: z.enum(MEAL_CATEGORIES).optional(),
      isFavorite: z.boolean().optional(),
      items: z
        .array(mealTemplateItemInputSchema)
        .min(1, "Meal template must contain at least one food item")
        .max(MAX_MEAL_TEMPLATE_ITEMS, `Maximum of ${MAX_MEAL_TEMPLATE_ITEMS} items allowed`)
        .optional(),
    })
    .strict()
    .refine((body) => Object.keys(body).length > 0, {
      message: "At least one field must be provided for update",
    }),
};

export const toggleMealTemplateFavoriteSchema = {
  params: z
    .object({
      id: objectIdSchema,
    })
    .strict(),
  body: z
    .object({
      isFavorite: z.boolean({ message: "isFavorite must be a boolean" }),
    })
    .strict(),
};

export const getRecentMealsSchema = {
  query: z.object({
    limit: z.coerce.number().int().min(1).max(30).optional().default(10),
  }),
};

export const quickLogMealSchema = {
  body: z
    .object({
      date: dateSchema,
      mealCategory: z.enum(MEAL_CATEGORIES).optional(),
      clientRequestId: z
        .string()
        .trim()
        .min(8, "clientRequestId must be at least 8 characters")
        .max(100, "clientRequestId must be 100 characters or fewer")
        .optional(),
      items: z
        .array(mealTemplateItemInputSchema)
        .min(1, "Select at least one food item to log")
        .max(MAX_MEAL_TEMPLATE_ITEMS, `Maximum of ${MAX_MEAL_TEMPLATE_ITEMS} items allowed`),
    })
    .strict(),
};
