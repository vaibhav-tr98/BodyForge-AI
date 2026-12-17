import {
  SupportedActivityMetric,
  TrackingProfile,
} from "../data/activityCatalog";
import { AppError } from "../errors/AppError";

export const MAX_ACTIVITY_DURATION_SECONDS = 86_400; // 24 hours max single-session limit
export const MIN_ACTIVITY_DURATION_SECONDS = 1;
export const MAX_ACTIVITY_DISTANCE_METERS = 500_000;
export const MAX_ACTIVITY_STEPS = 500_000;
export const MAX_ACTIVITY_ELEVATION_METERS = 30_000;
export const MIN_CADENCE_PER_MINUTE = 1;
export const MAX_CADENCE_PER_MINUTE = 300;
export const MIN_HEART_RATE_BPM = 30;
export const MAX_HEART_RATE_BPM = 250;
export const MIN_PERCEIVED_EXERTION = 1;
export const MAX_PERCEIVED_EXERTION = 10;
export const MAX_ACTIVITY_INTERVALS = 100;
export const MAX_ACTIVITY_ROUNDS = 100;
export const MAX_ACTIVITY_NOTES_LENGTH = 1000;
export const MIN_HISTORICAL_LOG_DATE = new Date("2000-01-01T00:00:00.000Z");

export interface ActivityMetricsInput {
  distanceMeters?: number;
  steps?: number;
  elevationGainMeters?: number;
  averageCadencePerMinute?: number;
  averageHeartRateBpm?: number;
  maximumHeartRateBpm?: number;
  perceivedExertion?: number;
}

export interface ActivityIntervalInput {
  sequence: number;
  workDurationSeconds: number;
  restDurationSeconds: number;
  distanceMeters?: number;
  perceivedExertion?: number;
}

export interface ActivityRoundInput {
  sequence: number;
  durationSeconds: number;
  restDurationSeconds?: number;
  perceivedExertion?: number;
}

export interface ActivityDerivedMetrics {
  averageSpeedMetersPerSecond?: number;
  averagePaceSecondsPerKm?: number;
  intervalCount?: number;
  roundCount?: number;
  totalWorkDurationSeconds?: number;
  totalRoundDurationSeconds?: number;
  totalRestDurationSeconds?: number;
}

/**
 * Central mapping between persisted session measurement fields and the canonical
 * ActivityDefinition capability strings declared in activityCatalog.ts.
 *
 * Notice that `durationSeconds` is stored once at the top level of ActivitySession
 * as the authoritative session duration (rather than duplicated inside `metrics`),
 * and `pace` / `speed` / aggregate counts are derived instead of duplicated.
 */
export const SESSION_METRIC_TO_CATALOG_CAPABILITY = {
  distanceMeters: "distance",
  steps: "steps",
  elevationGainMeters: "elevation",
  averageCadencePerMinute: "cadence",
  averageHeartRateBpm: "heart_rate",
  maximumHeartRateBpm: "heart_rate",
  perceivedExertion: "perceived_exertion",
} as const satisfies Record<keyof ActivityMetricsInput, SupportedActivityMetric>;

export interface ActivityDefinitionCompatibilityTarget {
  slug: string;
  trackingProfile: TrackingProfile;
  supportedMetrics: readonly SupportedActivityMetric[];
}

export interface SessionMeasurementsValidationInput {
  durationSeconds: number;
  metrics?: ActivityMetricsInput;
  intervals?: ActivityIntervalInput[];
  rounds?: ActivityRoundInput[];
}

export const hasSequentialOrdering = (
  items: ReadonlyArray<{ sequence: number }>
): boolean => items.every((item, idx) => item.sequence === idx + 1);

export const validateSessionMeasurementsAgainstDefinition = (
  definition: ActivityDefinitionCompatibilityTarget,
  input: SessionMeasurementsValidationInput
): void => {
  const supported = new Set<SupportedActivityMetric>(definition.supportedMetrics);

  if (
    !Number.isInteger(input.durationSeconds) ||
    input.durationSeconds < MIN_ACTIVITY_DURATION_SECONDS ||
    input.durationSeconds > MAX_ACTIVITY_DURATION_SECONDS
  ) {
    throw new AppError(
      `durationSeconds must be an integer between ${MIN_ACTIVITY_DURATION_SECONDS} and ${MAX_ACTIVITY_DURATION_SECONDS}`,
      400,
      true,
      "ERR_INVALID_ACTIVITY_DURATION"
    );
  }

  if (!supported.has("duration")) {
    throw new AppError(
      `Metric "duration" is not supported by activity "${definition.slug}"`,
      400,
      true,
      "ERR_UNSUPPORTED_ACTIVITY_METRIC"
    );
  }

  const metrics = input.metrics;
  if (metrics) {
    for (const [field, capability] of Object.entries(
      SESSION_METRIC_TO_CATALOG_CAPABILITY
    ) as Array<[keyof ActivityMetricsInput, SupportedActivityMetric]>) {
      if (metrics[field] !== undefined && !supported.has(capability)) {
        throw new AppError(
          `Metric "${field}" (${capability}) is not supported by activity "${definition.slug}"`,
          400,
          true,
          "ERR_UNSUPPORTED_ACTIVITY_METRIC"
        );
      }
    }

    if (
      metrics.averageHeartRateBpm !== undefined &&
      metrics.maximumHeartRateBpm !== undefined &&
      metrics.maximumHeartRateBpm < metrics.averageHeartRateBpm
    ) {
      throw new AppError(
        "maximumHeartRateBpm must be greater than or equal to averageHeartRateBpm",
        400,
        true,
        "ERR_INVALID_ACTIVITY_METRICS"
      );
    }
  }

  if (input.intervals !== undefined) {
    if (!supported.has("intervals")) {
      throw new AppError(
        `Interval details are not supported by activity "${definition.slug}"`,
        400,
        true,
        "ERR_UNSUPPORTED_ACTIVITY_METRIC"
      );
    }

    if (!supported.has("work_duration")) {
      throw new AppError(
        `Metric "work_duration" is not supported by activity "${definition.slug}"`,
        400,
        true,
        "ERR_UNSUPPORTED_ACTIVITY_METRIC"
      );
    }

    if (
      input.intervals.some((item) => item.restDurationSeconds > 0) &&
      !supported.has("rest_duration")
    ) {
      throw new AppError(
        `Metric "rest_duration" is not supported by activity "${definition.slug}"`,
        400,
        true,
        "ERR_UNSUPPORTED_ACTIVITY_METRIC"
      );
    }

    if (!hasSequentialOrdering(input.intervals)) {
      throw new AppError(
        "intervals must use consecutive sequence numbers starting at 1",
        400,
        true,
        "ERR_INVALID_ACTIVITY_INTERVALS"
      );
    }

    for (const interval of input.intervals) {
      if (interval.distanceMeters !== undefined && !supported.has("distance")) {
        throw new AppError(
          `Interval metric "distanceMeters" (distance) is not supported by activity "${definition.slug}"`,
          400,
          true,
          "ERR_UNSUPPORTED_ACTIVITY_METRIC"
        );
      }
      if (
        interval.perceivedExertion !== undefined &&
        !supported.has("perceived_exertion")
      ) {
        throw new AppError(
          `Interval metric "perceivedExertion" (perceived_exertion) is not supported by activity "${definition.slug}"`,
          400,
          true,
          "ERR_UNSUPPORTED_ACTIVITY_METRIC"
        );
      }
    }
  }

  if (input.rounds !== undefined) {
    if (!supported.has("rounds")) {
      throw new AppError(
        `Round details are not supported by activity "${definition.slug}"`,
        400,
        true,
        "ERR_UNSUPPORTED_ACTIVITY_METRIC"
      );
    }

    if (!hasSequentialOrdering(input.rounds)) {
      throw new AppError(
        "rounds must use consecutive sequence numbers starting at 1",
        400,
        true,
        "ERR_INVALID_ACTIVITY_ROUNDS"
      );
    }

    for (const round of input.rounds) {
      if (
        round.restDurationSeconds !== undefined &&
        !supported.has("rest_duration")
      ) {
        throw new AppError(
          `Round metric "restDurationSeconds" (rest_duration) is not supported by activity "${definition.slug}"`,
          400,
          true,
          "ERR_UNSUPPORTED_ACTIVITY_METRIC"
        );
      }
      if (
        round.perceivedExertion !== undefined &&
        !supported.has("perceived_exertion")
      ) {
        throw new AppError(
          `Round metric "perceivedExertion" (perceived_exertion) is not supported by activity "${definition.slug}"`,
          400,
          true,
          "ERR_UNSUPPORTED_ACTIVITY_METRIC"
        );
      }
    }
  }

  // Enforce structured interval/round detail for interval/round tracking profiles on completion
  if (
    definition.trackingProfile === "interval_cardio" &&
    supported.has("intervals") &&
    (!input.intervals || input.intervals.length === 0)
  ) {
    throw new AppError(
      `Activity "${definition.slug}" requires at least one interval record upon completion`,
      400,
      true,
      "ERR_INTERVAL_DETAILS_REQUIRED"
    );
  }

  if (
    definition.trackingProfile === "round_based_conditioning" &&
    supported.has("rounds") &&
    (!input.rounds || input.rounds.length === 0)
  ) {
    throw new AppError(
      `Activity "${definition.slug}" requires at least one round record upon completion`,
      400,
      true,
      "ERR_ROUND_DETAILS_REQUIRED"
    );
  }
};

export const computeDerivedActivityMetrics = (params: {
  durationSeconds?: number | null;
  metrics?: ActivityMetricsInput;
  intervals?: ReadonlyArray<ActivityIntervalInput>;
  rounds?: ReadonlyArray<ActivityRoundInput>;
}): ActivityDerivedMetrics | undefined => {
  const derived: ActivityDerivedMetrics = {};
  const durationSeconds = params.durationSeconds ?? undefined;
  const distanceMeters = params.metrics?.distanceMeters;

  if (
    typeof durationSeconds === "number" &&
    durationSeconds > 0 &&
    typeof distanceMeters === "number" &&
    distanceMeters > 0
  ) {
    derived.averageSpeedMetersPerSecond = Number(
      (distanceMeters / durationSeconds).toFixed(2)
    );
    derived.averagePaceSecondsPerKm = Number(
      ((durationSeconds / distanceMeters) * 1000).toFixed(1)
    );
  }

  if (params.intervals && params.intervals.length > 0) {
    derived.intervalCount = params.intervals.length;
    derived.totalWorkDurationSeconds = params.intervals.reduce(
      (sum, item) => sum + item.workDurationSeconds,
      0
    );
    derived.totalRestDurationSeconds = params.intervals.reduce(
      (sum, item) => sum + item.restDurationSeconds,
      0
    );
  }

  if (params.rounds && params.rounds.length > 0) {
    derived.roundCount = params.rounds.length;
    derived.totalRoundDurationSeconds = params.rounds.reduce(
      (sum, item) => sum + item.durationSeconds,
      0
    );
    const totalRoundRest = params.rounds.reduce(
      (sum, item) => sum + (item.restDurationSeconds ?? 0),
      0
    );
    if (
      params.rounds.some((item) => item.restDurationSeconds !== undefined)
    ) {
      derived.totalRestDurationSeconds =
        (derived.totalRestDurationSeconds ?? 0) + totalRoundRest;
    }
  }

  return Object.keys(derived).length > 0 ? derived : undefined;
};
