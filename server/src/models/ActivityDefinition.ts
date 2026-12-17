import { Document, Schema, model } from "mongoose";
import {
  ACTIVITY_INPUT_MODES,
  ACTIVITY_SLUG_REGEX,
  ActivityInputMode,
  CATALOG_ACTIVITY_TYPES,
  CatalogActivityType,
  SUPPORTED_ACTIVITY_METRICS,
  SupportedActivityMetric,
  TRACKING_PROFILES,
  TrackingProfile,
} from "../data/activityCatalog";

export interface IActivityDefinition extends Document {
  slug: string;
  name: string;
  description: string;
  activityType: CatalogActivityType;
  category?: string;
  isActive: boolean;
  trackingProfile: TrackingProfile;
  supportedMetrics: SupportedActivityMetric[];
  inputMode: ActivityInputMode;
  createdAt: Date;
  updatedAt: Date;
}

const activityDefinitionSchema = new Schema<IActivityDefinition>(
  {
    slug: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
      minlength: 2,
      maxlength: 80,
      match: [
        ACTIVITY_SLUG_REGEX,
        "Slug must contain lowercase alphanumeric words separated by hyphens",
      ],
    },
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 120,
    },
    description: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 500,
    },
    activityType: {
      type: String,
      enum: CATALOG_ACTIVITY_TYPES,
      required: true,
    },
    category: {
      type: String,
      trim: true,
      maxlength: 60,
    },
    isActive: {
      type: Boolean,
      default: true,
      required: true,
    },
    trackingProfile: {
      type: String,
      enum: TRACKING_PROFILES,
      required: true,
    },
    supportedMetrics: {
      type: [
        {
          type: String,
          enum: SUPPORTED_ACTIVITY_METRICS,
          required: true,
        },
      ],
      default: undefined,
      required: true,
      validate: {
        validator: (metrics: unknown) =>
          Array.isArray(metrics) &&
          metrics.length > 0 &&
          new Set(metrics).size === metrics.length,
        message: "supportedMetrics must be a non-empty list of unique metrics",
      },
    },
    inputMode: {
      type: String,
      enum: ACTIVITY_INPUT_MODES,
      default: "manual",
      required: true,
    },
  },
  { timestamps: true }
);

// Compound and targeted indexes for filtered catalogue listing and search
activityDefinitionSchema.index({
  isActive: 1,
  activityType: 1,
  trackingProfile: 1,
  name: 1,
  slug: 1,
});
activityDefinitionSchema.index({ activityType: 1, name: 1 });
activityDefinitionSchema.index({ trackingProfile: 1, name: 1 });
activityDefinitionSchema.index({ name: "text", description: "text" });

const ActivityDefinition = model<IActivityDefinition>(
  "ActivityDefinition",
  activityDefinitionSchema
);

export default ActivityDefinition;
