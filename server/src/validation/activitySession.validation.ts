import mongoose from "mongoose";
import { z } from "zod";
import {
  ACTIVITY_SLUG_REGEX,
  CATALOG_ACTIVITY_TYPES,
  CatalogActivityType,
} from "../data/activityCatalog";
import {
  ACTIVITY_SESSION_STATUSES,
  ActivitySessionStatus,
} from "../models/ActivitySession";
import {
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
  MIN_HISTORICAL_LOG_DATE,
  MIN_PERCEIVED_EXERTION,
  hasSequentialOrdering,
} from "../utils/activitySessionMetrics";

const ISO_DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

const parseDateBoundary = (
  raw: string,
  bound: "from" | "to"
): Date | null => {
  const trimmed = raw.trim();

  if (ISO_DATE_ONLY_REGEX.test(trimmed)) {
    const startOfDay = new Date(`${trimmed}T00:00:00.000Z`);
    if (
      Number.isNaN(startOfDay.getTime()) ||
      !startOfDay.toISOString().startsWith(trimmed)
    ) {
      return null;
    }
    return bound === "from"
      ? startOfDay
      : new Date(`${trimmed}T23:59:59.999Z`);
  }

  const parsedCheck = z.string().datetime({ offset: true }).safeParse(trimmed);
  if (!parsedCheck.success) {
    return null;
  }

  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

const optionalNormalizedEnum = <T extends readonly string[]>(
  allowed: T,
  fieldName: string
) =>
  z
    .string()
    .trim()
    .max(50, `${fieldName} is too long`)
    .optional()
    .transform((val, ctx) => {
      if (val === undefined || val === "") {
        return undefined;
      }
      const normalized = val.toLowerCase();
      if (!allowed.includes(normalized)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Invalid ${fieldName} "${val}". Allowed values: ${allowed.join(", ")}`,
        });
        return z.NEVER;
      }
      return normalized as T[number];
    });

export const activitySessionIdParamSchema = z.object({
  id: z
    .string({ message: "Invalid activity session ID" })
    .refine((val) => mongoose.isObjectIdOrHexString(val), {
      message: "Invalid activity session ID",
    }),
});

export const startActivitySessionSchema = z
  .object({
    activitySlug: z
      .string({ message: "activitySlug is required" })
      .trim()
      .toLowerCase()
      .min(2, "activitySlug is invalid")
      .max(80, "activitySlug is too long")
      .regex(
        ACTIVITY_SLUG_REGEX,
        "activitySlug must contain lowercase alphanumeric segments separated by hyphens"
      ),
  })
  .strict();

const activityIntervalInputSchema = z
  .object({
    sequence: z
      .number({ message: "sequence is required" })
      .int("Interval sequence must be an integer")
      .min(1, "Interval sequence must be >= 1"),
    workDurationSeconds: z
      .number({ message: "workDurationSeconds is required" })
      .int("workDurationSeconds must be an integer")
      .min(
        MIN_ACTIVITY_DURATION_SECONDS,
        `workDurationSeconds must be >= ${MIN_ACTIVITY_DURATION_SECONDS}`
      )
      .max(
        MAX_ACTIVITY_DURATION_SECONDS,
        `workDurationSeconds must be <= ${MAX_ACTIVITY_DURATION_SECONDS}`
      ),
    restDurationSeconds: z
      .number({ message: "restDurationSeconds is required" })
      .int("restDurationSeconds must be an integer")
      .min(0, "restDurationSeconds must be >= 0")
      .max(
        MAX_ACTIVITY_DURATION_SECONDS,
        `restDurationSeconds must be <= ${MAX_ACTIVITY_DURATION_SECONDS}`
      ),
    distanceMeters: z
      .number()
      .finite("distanceMeters must be finite")
      .min(0, "distanceMeters must be >= 0")
      .max(
        MAX_ACTIVITY_DISTANCE_METERS,
        `distanceMeters must be <= ${MAX_ACTIVITY_DISTANCE_METERS}`
      )
      .optional(),
    perceivedExertion: z
      .number()
      .int("perceivedExertion must be an integer")
      .min(
        MIN_PERCEIVED_EXERTION,
        `perceivedExertion must be between ${MIN_PERCEIVED_EXERTION} and ${MAX_PERCEIVED_EXERTION}`
      )
      .max(
        MAX_PERCEIVED_EXERTION,
        `perceivedExertion must be between ${MIN_PERCEIVED_EXERTION} and ${MAX_PERCEIVED_EXERTION}`
      )
      .optional(),
  })
  .strict();

const activityRoundInputSchema = z
  .object({
    sequence: z
      .number({ message: "sequence is required" })
      .int("Round sequence must be an integer")
      .min(1, "Round sequence must be >= 1"),
    durationSeconds: z
      .number({ message: "durationSeconds is required" })
      .int("Round durationSeconds must be an integer")
      .min(
        MIN_ACTIVITY_DURATION_SECONDS,
        `Round durationSeconds must be >= ${MIN_ACTIVITY_DURATION_SECONDS}`
      )
      .max(
        MAX_ACTIVITY_DURATION_SECONDS,
        `Round durationSeconds must be <= ${MAX_ACTIVITY_DURATION_SECONDS}`
      ),
    restDurationSeconds: z
      .number()
      .int("restDurationSeconds must be an integer")
      .min(0, "restDurationSeconds must be >= 0")
      .max(
        MAX_ACTIVITY_DURATION_SECONDS,
        `restDurationSeconds must be <= ${MAX_ACTIVITY_DURATION_SECONDS}`
      )
      .optional(),
    perceivedExertion: z
      .number()
      .int("perceivedExertion must be an integer")
      .min(
        MIN_PERCEIVED_EXERTION,
        `perceivedExertion must be between ${MIN_PERCEIVED_EXERTION} and ${MAX_PERCEIVED_EXERTION}`
      )
      .max(
        MAX_PERCEIVED_EXERTION,
        `perceivedExertion must be between ${MIN_PERCEIVED_EXERTION} and ${MAX_PERCEIVED_EXERTION}`
      )
      .optional(),
  })
  .strict();

const intervalsArraySchema = z
  .array(activityIntervalInputSchema)
  .max(
    MAX_ACTIVITY_INTERVALS,
    `Maximum of ${MAX_ACTIVITY_INTERVALS} intervals allowed per session`
  )
  .refine((items) => hasSequentialOrdering(items), {
    message: "intervals must have consecutive sequence numbers starting at 1",
  });

const roundsArraySchema = z
  .array(activityRoundInputSchema)
  .max(
    MAX_ACTIVITY_ROUNDS,
    `Maximum of ${MAX_ACTIVITY_ROUNDS} rounds allowed per session`
  )
  .refine((items) => hasSequentialOrdering(items), {
    message: "rounds must have consecutive sequence numbers starting at 1",
  });

const baseOptionalMetricsShape = {
  distanceMeters: z
    .number()
    .finite("distanceMeters must be finite")
    .min(0, "distanceMeters must be >= 0")
    .max(
      MAX_ACTIVITY_DISTANCE_METERS,
      `distanceMeters must be <= ${MAX_ACTIVITY_DISTANCE_METERS}`
    )
    .optional(),
  steps: z
    .number()
    .int("steps must be an integer")
    .min(0, "steps must be >= 0")
    .max(MAX_ACTIVITY_STEPS, `steps must be <= ${MAX_ACTIVITY_STEPS}`)
    .optional(),
  elevationGainMeters: z
    .number()
    .finite("elevationGainMeters must be finite")
    .min(0, "elevationGainMeters must be >= 0")
    .max(
      MAX_ACTIVITY_ELEVATION_METERS,
      `elevationGainMeters must be <= ${MAX_ACTIVITY_ELEVATION_METERS}`
    )
    .optional(),
  averageCadencePerMinute: z
    .number()
    .int("averageCadencePerMinute must be an integer")
    .min(
      MIN_CADENCE_PER_MINUTE,
      `averageCadencePerMinute must be >= ${MIN_CADENCE_PER_MINUTE}`
    )
    .max(
      MAX_CADENCE_PER_MINUTE,
      `averageCadencePerMinute must be <= ${MAX_CADENCE_PER_MINUTE}`
    )
    .optional(),
  averageHeartRateBpm: z
    .number()
    .int("averageHeartRateBpm must be an integer")
    .min(
      MIN_HEART_RATE_BPM,
      `averageHeartRateBpm must be >= ${MIN_HEART_RATE_BPM}`
    )
    .max(
      MAX_HEART_RATE_BPM,
      `averageHeartRateBpm must be <= ${MAX_HEART_RATE_BPM}`
    )
    .optional(),
  maximumHeartRateBpm: z
    .number()
    .int("maximumHeartRateBpm must be an integer")
    .min(
      MIN_HEART_RATE_BPM,
      `maximumHeartRateBpm must be >= ${MIN_HEART_RATE_BPM}`
    )
    .max(
      MAX_HEART_RATE_BPM,
      `maximumHeartRateBpm must be <= ${MAX_HEART_RATE_BPM}`
    )
    .optional(),
  perceivedExertion: z
    .number()
    .int("perceivedExertion must be an integer")
    .min(
      MIN_PERCEIVED_EXERTION,
      `perceivedExertion must be between ${MIN_PERCEIVED_EXERTION} and ${MAX_PERCEIVED_EXERTION}`
    )
    .max(
      MAX_PERCEIVED_EXERTION,
      `perceivedExertion must be between ${MIN_PERCEIVED_EXERTION} and ${MAX_PERCEIVED_EXERTION}`
    )
    .optional(),
};

const notesSchema = z
  .string()
  .trim()
  .max(
    MAX_ACTIVITY_NOTES_LENGTH,
    `notes cannot exceed ${MAX_ACTIVITY_NOTES_LENGTH} characters`
  )
  .transform((val) => (val === "" ? undefined : val));

const liveCompletionMetricsSchema = z
  .object({
    ...baseOptionalMetricsShape,
    durationSeconds: z.unknown().optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.durationSeconds !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["durationSeconds"],
        message:
          "Elapsed duration is calculated by the server for live sessions and cannot be supplied",
      });
    }
    if (
      data.averageHeartRateBpm !== undefined &&
      data.maximumHeartRateBpm !== undefined &&
      data.maximumHeartRateBpm < data.averageHeartRateBpm
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["maximumHeartRateBpm"],
        message:
          "maximumHeartRateBpm must be greater than or equal to averageHeartRateBpm",
      });
    }
  });

export const completeActivitySessionSchema = z
  .object({
    metrics: liveCompletionMetricsSchema.optional(),
    intervals: intervalsArraySchema.optional(),
    rounds: roundsArraySchema.optional(),
    notes: notesSchema.optional(),
  })
  .strict()
  .optional()
  .default({});

export const abandonActivitySessionSchema = z
  .object({
    notes: notesSchema.optional(),
  })
  .strict()
  .optional()
  .default({});

const manualLogMetricsSchema = z
  .object({
    durationSeconds: z
      .number({ message: "metrics.durationSeconds is required" })
      .int("durationSeconds must be an integer")
      .min(
        MIN_ACTIVITY_DURATION_SECONDS,
        `durationSeconds must be >= ${MIN_ACTIVITY_DURATION_SECONDS}`
      )
      .max(
        MAX_ACTIVITY_DURATION_SECONDS,
        `durationSeconds must be <= ${MAX_ACTIVITY_DURATION_SECONDS}`
      ),
    ...baseOptionalMetricsShape,
  })
  .strict()
  .superRefine((data, ctx) => {
    if (
      data.averageHeartRateBpm !== undefined &&
      data.maximumHeartRateBpm !== undefined &&
      data.maximumHeartRateBpm < data.averageHeartRateBpm
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["maximumHeartRateBpm"],
        message:
          "maximumHeartRateBpm must be greater than or equal to averageHeartRateBpm",
      });
    }
  });

export const createManualActivitySessionSchema = z
  .object({
    activitySlug: z
      .string({ message: "activitySlug is required" })
      .trim()
      .toLowerCase()
      .min(2, "activitySlug is invalid")
      .max(80, "activitySlug is too long")
      .regex(
        ACTIVITY_SLUG_REGEX,
        "activitySlug must contain lowercase alphanumeric segments separated by hyphens"
      ),
    startedAt: z
      .string({ message: "startedAt is required" })
      .datetime({
        offset: true,
        message: "startedAt must be a valid ISO-8601 datetime with timezone offset",
      }),
    metrics: manualLogMetricsSchema,
    intervals: intervalsArraySchema.optional(),
    rounds: roundsArraySchema.optional(),
    notes: notesSchema.optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    const start = new Date(data.startedAt);
    if (Number.isNaN(start.getTime())) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["startedAt"],
        message: "startedAt must be a valid date",
      });
      return;
    }

    const now = new Date();
    if (start.getTime() < MIN_HISTORICAL_LOG_DATE.getTime()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["startedAt"],
        message: `startedAt cannot be earlier than ${MIN_HISTORICAL_LOG_DATE.toISOString()}`,
      });
    }

    if (start.getTime() > now.getTime()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["startedAt"],
        message: "startedAt cannot be in the future",
      });
    }

    const completedAtMs = start.getTime() + data.metrics.durationSeconds * 1000;
    if (completedAtMs > now.getTime()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["metrics", "durationSeconds"],
        message:
          "Computed completedAt (startedAt + durationSeconds) cannot be in the future",
      });
    }
  });

export const listActivitySessionsQuerySchema = z
  .object({
    activityType: optionalNormalizedEnum<typeof CATALOG_ACTIVITY_TYPES>(
      CATALOG_ACTIVITY_TYPES,
      "activityType"
    ) as unknown as z.ZodType<CatalogActivityType | undefined>,
    activitySlug: z
      .string()
      .trim()
      .max(80, "activitySlug is too long")
      .optional()
      .transform((val, ctx) => {
        if (val === undefined || val === "") return undefined;
        const normalized = val.toLowerCase();
        if (!ACTIVITY_SLUG_REGEX.test(normalized)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `Invalid activitySlug "${val}"`,
          });
          return z.NEVER;
        }
        return normalized;
      }),
    status: optionalNormalizedEnum<typeof ACTIVITY_SESSION_STATUSES>(
      ACTIVITY_SESSION_STATUSES,
      "status"
    ) as unknown as z.ZodType<ActivitySessionStatus | undefined>,
    from: z
      .string()
      .trim()
      .max(60, "from date is too long")
      .optional()
      .transform((val, ctx) => {
        if (val === undefined || val === "") return undefined;
        const parsed = parseDateBoundary(val, "from");
        if (!parsed) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message:
              "from must be a valid YYYY-MM-DD date or ISO-8601 datetime with offset",
          });
          return z.NEVER;
        }
        return parsed;
      }),
    to: z
      .string()
      .trim()
      .max(60, "to date is too long")
      .optional()
      .transform((val, ctx) => {
        if (val === undefined || val === "") return undefined;
        const parsed = parseDateBoundary(val, "to");
        if (!parsed) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message:
              "to must be a valid YYYY-MM-DD date or ISO-8601 datetime with offset",
          });
          return z.NEVER;
        }
        return parsed;
      }),
    page: z.coerce
      .number()
      .int("Page must be an integer")
      .min(1, "Page must be at least 1")
      .default(1),
    limit: z.coerce
      .number()
      .int("Limit must be an integer")
      .min(1, "Limit must be at least 1")
      .max(100, "Limit cannot exceed 100")
      .default(20),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.from && data.to && data.from.getTime() > data.to.getTime()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["from"],
        message: "from must be before or equal to to",
      });
    }
  });

export type StartActivitySessionInput = z.infer<typeof startActivitySessionSchema>;
export type CompleteActivitySessionInput = z.infer<typeof completeActivitySessionSchema>;
export type AbandonActivitySessionInput = z.infer<typeof abandonActivitySessionSchema>;
export type CreateManualActivitySessionBody = z.infer<
  typeof createManualActivitySessionSchema
>;
export type ListActivitySessionsQuery = z.infer<
  typeof listActivitySessionsQuerySchema
>;
