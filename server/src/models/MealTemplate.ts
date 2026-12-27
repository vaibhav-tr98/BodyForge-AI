import { Document, Schema, Types, model } from "mongoose";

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

export const MAX_MEAL_TEMPLATE_ITEMS = 30;
export const MAX_MEAL_TEMPLATE_QUANTITY = 10000;

export interface IMealTemplateItem {
  foodId: Types.ObjectId;
  foodNameSnapshot: string;
  quantity: number;
  unit: string;
}

export interface IMealTemplate extends Document {
  user: Types.ObjectId;
  name: string;
  category: MealCategory;
  isFavorite: boolean;
  items: IMealTemplateItem[];
  createdAt: Date;
  updatedAt: Date;
}

const mealTemplateItemSchema = new Schema<IMealTemplateItem>(
  {
    foodId: {
      type: Schema.Types.ObjectId,
      ref: "Food",
      required: true,
    },
    foodNameSnapshot: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 200,
    },
    quantity: {
      type: Number,
      required: true,
      min: [0.01, "Quantity must be greater than 0"],
      max: [MAX_MEAL_TEMPLATE_QUANTITY, `Quantity cannot exceed ${MAX_MEAL_TEMPLATE_QUANTITY}`],
      validate: {
        validator: (value: unknown) =>
          typeof value === "number" && Number.isFinite(value) && value > 0,
        message: "Quantity must be a positive finite number",
      },
    },
    unit: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 20,
    },
  },
  { _id: false }
);

const mealTemplateSchema = new Schema<IMealTemplate>(
  {
    user: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 100,
    },
    category: {
      type: String,
      enum: MEAL_CATEGORIES,
      default: "other",
      required: true,
    },
    isFavorite: {
      type: Boolean,
      default: false,
      required: true,
    },
    items: {
      type: [mealTemplateItemSchema],
      required: true,
      validate: [
        {
          validator: (items: unknown[]) => Array.isArray(items) && items.length >= 1,
          message: "Meal template must contain at least one food item",
        },
        {
          validator: (items: unknown[]) =>
            Array.isArray(items) && items.length <= MAX_MEAL_TEMPLATE_ITEMS,
          message: `Meal template cannot exceed ${MAX_MEAL_TEMPLATE_ITEMS} food items`,
        },
      ],
    },
  },
  { timestamps: true }
);

// Non-overlapping compound indexes for user-scoped template listing & filtering
mealTemplateSchema.index({ user: 1, isFavorite: -1, updatedAt: -1 });
mealTemplateSchema.index({ user: 1, category: 1, updatedAt: -1 });

const MealTemplate = model<IMealTemplate>("MealTemplate", mealTemplateSchema);

export default MealTemplate;
