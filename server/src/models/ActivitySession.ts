import { Document, Schema, Types, model } from "mongoose";
import {
  ACTIVITY_SLUG_REGEX,
  CATALOG_ACTIVITY_TYPES,
  CatalogActivityType,
  TRACKING_PROFILES,
  TrackingProfile,
} from "../data/activityCatalog";
import {
  ActivityIntervalInput,
  ActivityMetricsInput,
  ActivityRoundInput,
  MAX_ACTIVITY_DISTANCE_METERS,
  MAX_ACTIVITY_DURATION_SECONDS,
  MAX_ACTIVITY_ELEVATION_METERS,
  MAX_ACTIVITY_INTERVALS,
  MAX_ACTIVITY_NOTES_LENGTH,
  MAX_ACTIVITY_ROUNDS,
  MAX_ACTIVITY_STEPS,
  MAX_CADENCE_PER_MINUTE,
  MAX_HEART_RATE_BPM,
  MAX_PERCEIVED_EXERTION,
  MIN_ACTIVITY_DURATION_SECONDS,
  MIN_CADENCE_PER_MINUTE,
  MIN_HEART_RATE_BPM,
  MIN_PERCEIVED_EXERTION,
  hasSequentialOrdering,
} from "../utils/activitySessionMetrics";

export const ACTIVITY_SESSION_STATUSES = [
  "in_progress",
  "completed",
  "abandoned",
] as const;

export type ActivitySessionStatus = (typeof ACTIVITY_SESSION_STATUSES)[number];

export const ACTIVITY_ENTRY_MODES = ["live", "manual_log"] as const;

export type ActivityEntryMode = (typeof ACTIVITY_ENTRY_MODES)[number];

/**
 * Only trusted `manual` recording source is supported in this phase.
 * Future phases can extend this union through trusted server/native adapters
 * (`native_sensors`, `gps`, `apple_healthkit`, `android_health_connect`, `imported`)
 * without allowing unverified client spoofing.
 */
export const ACTIVITY_RECORDING_SOURCES = ["manual"] as const;

export type ActivityRecordingSource =
  (typeof ACTIVITY_RECORDING_SOURCES)[number];

export interface IActivitySessionMetrics extends ActivityMetricsInput {}
export interface IActivityInterval extends ActivityIntervalInput {}
export interface IActivityRound extends ActivityRoundInput {}

export interface IActivitySession extends Document {
  userId: Types.ObjectId;
  activityDefinitionId: Types.ObjectId;
  activitySlug: string;
  activityName: string;
  activityType: CatalogActivityType;
  trackingProfile: TrackingProfile;
  entryMode: ActivityEntryMode;
  recordingSource: ActivityRecordingSource;
  status: ActivitySessionStatus;
  startedAt: Date;
  completedAt?: Date | null;
  abandonedAt?: Date | null;
  durationSeconds?: number | null;
  metrics?: IActivitySessionMetrics;
  intervals?: IActivityInterval[];
  rounds?: IActivityRound[];
  notes?: string;
  createdAt: Date;
  updatedAt: Date;
}

const isInteger = (val: unknown): boolean =>
  typeof val === "number" && Number.isInteger(val);

const getDocumentContext = (ctx: unknown): Partial<IActivitySession> | null =>
  ctx &&
  typeof (ctx as { getUpdate?: unknown }).getUpdate !== "function" &&
  typeof (ctx as { status?: unknown }).status === "string"
    ? (ctx as Partial<IActivitySession>)
    : null;

const validateLifecycleTimestamp = (
  ctx: unknown,
  val: Date | null,
  expectedStatus: "completed" | "abandoned"
): boolean => {
  const doc = getDocumentContext(ctx);
  if (!doc) return true;

  if (doc.status === expectedStatus) {
    if (!(val instanceof Date) || Number.isNaN(val.getTime())) {
      return false;
    }
    if (doc.startedAt && val.getTime() < doc.startedAt.getTime()) {
      return false;
    }
    return true;
  }

  if ((ACTIVITY_SESSION_STATUSES as readonly string[]).includes(doc.status!)) {
    return val === null || val === undefined;
  }

  return true;
};

const activitySessionMetricsSchema = new Schema<IActivitySessionMetrics>(
  {
    distanceMeters: {
      type: Number,
      min: 0,
      max: MAX_ACTIVITY_DISTANCE_METERS,
    },
    steps: {
      type: Number,
      min: 0,
      max: MAX_ACTIVITY_STEPS,
      validate: {
        validator: isInteger,
        message: "steps must be an integer",
      },
    },
    elevationGainMeters: {
      type: Number,
      min: 0,
      max: MAX_ACTIVITY_ELEVATION_METERS,
    },
    averageCadencePerMinute: {
      type: Number,
      min: MIN_CADENCE_PER_MINUTE,
      max: MAX_CADENCE_PER_MINUTE,
      validate: {
        validator: isInteger,
        message: "averageCadencePerMinute must be an integer",
      },
    },
    averageHeartRateBpm: {
      type: Number,
      min: MIN_HEART_RATE_BPM,
      max: MAX_HEART_RATE_BPM,
      validate: {
        validator: isInteger,
        message: "averageHeartRateBpm must be an integer",
      },
    },
    maximumHeartRateBpm: {
      type: Number,
      min: MIN_HEART_RATE_BPM,
      max: MAX_HEART_RATE_BPM,
      validate: {
        validator: isInteger,
        message: "maximumHeartRateBpm must be an integer",
      },
    },
    perceivedExertion: {
      type: Number,
      min: MIN_PERCEIVED_EXERTION,
      max: MAX_PERCEIVED_EXERTION,
      validate: {
        validator: isInteger,
        message: "perceivedExertion must be an integer between 1 and 10",
      },
    },
  },
  { _id: false }
);

const activityIntervalSchema = new Schema<IActivityInterval>(
  {
    sequence: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: isInteger,
        message: "interval sequence must be an integer >= 1",
      },
    },
    workDurationSeconds: {
      type: Number,
      required: true,
      min: MIN_ACTIVITY_DURATION_SECONDS,
      max: MAX_ACTIVITY_DURATION_SECONDS,
      validate: {
        validator: isInteger,
        message: "workDurationSeconds must be a positive integer",
      },
    },
    restDurationSeconds: {
      type: Number,
      required: true,
      min: 0,
      max: MAX_ACTIVITY_DURATION_SECONDS,
      validate: {
        validator: isInteger,
        message: "restDurationSeconds must be a non-negative integer",
      },
    },
    distanceMeters: {
      type: Number,
      min: 0,
      max: MAX_ACTIVITY_DISTANCE_METERS,
    },
    perceivedExertion: {
      type: Number,
      min: MIN_PERCEIVED_EXERTION,
      max: MAX_PERCEIVED_EXERTION,
      validate: {
        validator: isInteger,
        message: "perceivedExertion must be an integer between 1 and 10",
      },
    },
  },
  { _id: false }
);

const activityRoundSchema = new Schema<IActivityRound>(
  {
    sequence: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: isInteger,
        message: "round sequence must be an integer >= 1",
      },
    },
    durationSeconds: {
      type: Number,
      required: true,
      min: MIN_ACTIVITY_DURATION_SECONDS,
      max: MAX_ACTIVITY_DURATION_SECONDS,
      validate: {
        validator: isInteger,
        message: "round durationSeconds must be a positive integer",
      },
    },
    restDurationSeconds: {
      type: Number,
      min: 0,
      max: MAX_ACTIVITY_DURATION_SECONDS,
      validate: {
        validator: isInteger,
        message: "round restDurationSeconds must be a non-negative integer",
      },
    },
    perceivedExertion: {
      type: Number,
      min: MIN_PERCEIVED_EXERTION,
      max: MAX_PERCEIVED_EXERTION,
      validate: {
        validator: isInteger,
        message: "perceivedExertion must be an integer between 1 and 10",
      },
    },
  },
  { _id: false }
);

const activitySessionSchema = new Schema<IActivitySession>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },
    activityDefinitionId: {
      type: Schema.Types.ObjectId,
      ref: "ActivityDefinition",
      required: true,
      immutable: true,
    },
    activitySlug: {
      type: String,
      required: true,
      immutable: true,
      trim: true,
      lowercase: true,
      minlength: 2,
      maxlength: 80,
      match: [ACTIVITY_SLUG_REGEX, "Invalid activitySlug snapshot"],
    },
    activityName: {
      type: String,
      required: true,
      immutable: true,
      trim: true,
      minlength: 1,
      maxlength: 120,
    },
    activityType: {
      type: String,
      enum: CATALOG_ACTIVITY_TYPES,
      required: true,
      immutable: true,
    },
    trackingProfile: {
      type: String,
      enum: TRACKING_PROFILES,
      required: true,
      immutable: true,
    },
    entryMode: {
      type: String,
      enum: ACTIVITY_ENTRY_MODES,
      required: true,
      default: "live",
      immutable: true,
    },
    recordingSource: {
      type: String,
      enum: ACTIVITY_RECORDING_SOURCES,
      required: true,
      default: "manual",
      immutable: true,
    },
    status: {
      type: String,
      enum: ACTIVITY_SESSION_STATUSES,
      required: true,
      default: "in_progress",
    },
    startedAt: {
      type: Date,
      required: true,
      immutable: true,
    },
    completedAt: {
      type: Date,
      default: null,
      set: (val: Date | null | undefined) => (val === undefined ? null : val),
      validate: {
        validator: function (this: unknown, val: Date | null) {
          return validateLifecycleTimestamp(this, val, "completed");
        },
        message:
          "completedAt must match lifecycle state and cannot be earlier than startedAt",
      },
    },
    abandonedAt: {
      type: Date,
      default: null,
      set: (val: Date | null | undefined) => (val === undefined ? null : val),
      validate: {
        validator: function (this: unknown, val: Date | null) {
          return validateLifecycleTimestamp(this, val, "abandoned");
        },
        message:
          "abandonedAt must match lifecycle state and cannot be earlier than startedAt",
      },
    },
    durationSeconds: {
      type: Number,
      default: null,
      set: (val: number | null | undefined) => (val === undefined ? null : val),
      validate: {
        validator: function (this: unknown, val: unknown) {
          const isValidNumber =
            isInteger(val) &&
            (val as number) >= MIN_ACTIVITY_DURATION_SECONDS &&
            (val as number) <= MAX_ACTIVITY_DURATION_SECONDS;

          if (val !== null && val !== undefined && !isValidNumber) {
            return false;
          }

          const doc = getDocumentContext(this);
          if (!doc) return true;

          if (doc.status === "completed") {
            return isValidNumber;
          }
          if (doc.status === "in_progress" || doc.status === "abandoned") {
            return val === null || val === undefined;
          }
          return true;
        },
        message: `durationSeconds must satisfy lifecycle state and be an integer between ${MIN_ACTIVITY_DURATION_SECONDS} and ${MAX_ACTIVITY_DURATION_SECONDS}`,
      },
    },
    metrics: {
      type: activitySessionMetricsSchema,
      default: undefined,
      validate: {
        validator: (val: IActivitySessionMetrics | undefined) => {
          if (!val) return true;
          if (
            val.averageHeartRateBpm !== undefined &&
            val.maximumHeartRateBpm !== undefined
          ) {
            return val.maximumHeartRateBpm >= val.averageHeartRateBpm;
          }
          return true;
        },
        message:
          "maximumHeartRateBpm must be greater than or equal to averageHeartRateBpm",
      },
    },
    intervals: {
      type: [activityIntervalSchema],
      default: undefined,
      validate: {
        validator: (vals: IActivityInterval[] | undefined) =>
          vals === undefined ||
          (Array.isArray(vals) &&
            vals.length <= MAX_ACTIVITY_INTERVALS &&
            hasSequentialOrdering(vals)),
        message: `intervals must contain at most ${MAX_ACTIVITY_INTERVALS} entries ordered sequentially from 1`,
      },
    },
    rounds: {
      type: [activityRoundSchema],
      default: undefined,
      validate: {
        validator: (vals: IActivityRound[] | undefined) =>
          vals === undefined ||
          (Array.isArray(vals) &&
            vals.length <= MAX_ACTIVITY_ROUNDS &&
            hasSequentialOrdering(vals)),
        message: `rounds must contain at most ${MAX_ACTIVITY_ROUNDS} entries ordered sequentially from 1`,
      },
    },
    notes: {
      type: String,
      trim: true,
      maxlength: MAX_ACTIVITY_NOTES_LENGTH,
    },
  },
  { timestamps: true }
);

// Non-overlapping compound indexes aligned with GET /api/activity-sessions query patterns
activitySessionSchema.index({ userId: 1, startedAt: -1 });
activitySessionSchema.index({ userId: 1, status: 1, startedAt: -1 });
activitySessionSchema.index({ userId: 1, activitySlug: 1, startedAt: -1 });
activitySessionSchema.index({ userId: 1, activityType: 1, startedAt: -1 });

const ActivitySession = model<IActivitySession>(
  "ActivitySession",
  activitySessionSchema
);

export default ActivitySession;
