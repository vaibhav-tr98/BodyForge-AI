import { Document, Schema, Types, model } from "mongoose";

export type NutritionTrackingStatus = "complete" | "partial" | "unknown";

export interface INutritionDayStatus extends Document {
  user: Types.ObjectId;
  date: string;
  trackingStatus: NutritionTrackingStatus;
  confirmedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const nutritionDayStatusSchema = new Schema<INutritionDayStatus>(
  {
    user: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    date: { type: String, required: true, index: true },
    trackingStatus: {
      type: String,
      enum: ["complete", "partial", "unknown"],
      required: true,
      default: "unknown",
    },
    confirmedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

nutritionDayStatusSchema.index({ user: 1, date: 1 }, { unique: true });

export default model<INutritionDayStatus>("NutritionDayStatus", nutritionDayStatusSchema);
