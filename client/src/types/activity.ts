export const CATALOG_ACTIVITY_TYPES = [
  "cardio",
  "mobility",
  "conditioning",
] as const;

export type CatalogActivityType = (typeof CATALOG_ACTIVITY_TYPES)[number];

export const TRACKING_PROFILES = [
  "continuous_cardio",
  "interval_cardio",
  "timed_mobility",
  "round_based_conditioning",
] as const;

export type TrackingProfile = (typeof TRACKING_PROFILES)[number];

export const SUPPORTED_ACTIVITY_METRICS = [
  "duration",
  "distance",
  "steps",
  "pace",
  "speed",
  "cadence",
  "elevation",
  "intervals",
  "rounds",
  "work_duration",
  "rest_duration",
  "heart_rate",
  "perceived_exertion",
] as const;

export type SupportedActivityMetric = (typeof SUPPORTED_ACTIVITY_METRICS)[number];

export const ACTIVITY_INPUT_MODES = ["manual", "device_optional"] as const;

export type ActivityInputMode = (typeof ACTIVITY_INPUT_MODES)[number];

export const ACTIVITY_SESSION_STATUSES = [
  "in_progress",
  "completed",
  "abandoned",
] as const;

export type ActivitySessionStatus = (typeof ACTIVITY_SESSION_STATUSES)[number];

export const ACTIVITY_ENTRY_MODES = ["live", "manual_log"] as const;

export type ActivityEntryMode = (typeof ACTIVITY_ENTRY_MODES)[number];

export const ACTIVITY_RECORDING_SOURCES = ["manual"] as const;

export type ActivityRecordingSource =
  (typeof ACTIVITY_RECORDING_SOURCES)[number];

export const MAX_ACTIVITY_DURATION_SECONDS = 86_400;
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
export const MIN_HISTORICAL_LOG_MS = Date.UTC(2000, 0, 1, 0, 0, 0, 0);

export interface ActivityDefinition {
  id: string;
  slug: string;
  name: string;
  description: string;
  activityType: CatalogActivityType;
  category?: string;
  isActive: boolean;
  trackingProfile: TrackingProfile;
  supportedMetrics: SupportedActivityMetric[];
  inputMode: ActivityInputMode;
}

export interface PaginatedActivities {
  activities: ActivityDefinition[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface ActivityCatalogueFilters {
  activityType?: CatalogActivityType | "";
  trackingProfile?: TrackingProfile | "";
  q?: string;
  page?: number;
  limit?: number;
}

export interface ActivitySessionMetrics {
  distanceMeters?: number;
  steps?: number;
  elevationGainMeters?: number;
  averageCadencePerMinute?: number;
  averageHeartRateBpm?: number;
  maximumHeartRateBpm?: number;
  perceivedExertion?: number;
}

export interface ActivityManualLogMetrics extends ActivitySessionMetrics {
  durationSeconds: number;
}

export interface ActivityIntervalRecord {
  sequence: number;
  workDurationSeconds: number;
  restDurationSeconds: number;
  distanceMeters?: number;
  perceivedExertion?: number;
}

export interface ActivityRoundRecord {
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

export interface ActivitySession {
  id: string;
  userId: string;
  activityDefinitionId: string;
  activitySlug: string;
  activityName: string;
  activityType: CatalogActivityType;
  trackingProfile: TrackingProfile;
  entryMode: ActivityEntryMode;
  recordingSource: ActivityRecordingSource;
  status: ActivitySessionStatus;
  startedAt: string;
  completedAt: string | null;
  abandonedAt: string | null;
  durationSeconds: number | null;
  metrics?: ActivitySessionMetrics;
  intervals?: ActivityIntervalRecord[];
  rounds?: ActivityRoundRecord[];
  derivedMetrics?: ActivityDerivedMetrics;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PaginatedActivitySessions {
  sessions: ActivitySession[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface StartActivitySessionRequest {
  activitySlug: string;
}

export interface CompleteActivitySessionRequest {
  metrics?: ActivitySessionMetrics;
  intervals?: ActivityIntervalRecord[];
  rounds?: ActivityRoundRecord[];
  notes?: string;
}

export interface AbandonActivitySessionRequest {
  notes?: string;
}

export interface CreateManualActivitySessionRequest {
  activitySlug: string;
  startedAt: string;
  metrics: ActivityManualLogMetrics;
  intervals?: ActivityIntervalRecord[];
  rounds?: ActivityRoundRecord[];
  notes?: string;
}

export interface ActivitySessionHistoryFilters {
  activityType?: CatalogActivityType | "";
  activitySlug?: string;
  status?: ActivitySessionStatus | "";
  from?: string;
  to?: string;
  page?: number;
  limit?: number;
}

export const ACTIVITY_TYPE_LABELS: Record<CatalogActivityType, string> = {
  cardio: "Cardio",
  mobility: "Mobility",
  conditioning: "Conditioning",
};

export const TRACKING_PROFILE_LABELS: Record<TrackingProfile, string> = {
  continuous_cardio: "Continuous Cardio",
  interval_cardio: "Interval Cardio",
  timed_mobility: "Timed Mobility",
  round_based_conditioning: "Round Conditioning",
};

export const METRIC_CAPABILITY_LABELS: Record<SupportedActivityMetric, string> = {
  duration: "Duration",
  distance: "Distance",
  steps: "Steps",
  pace: "Pace",
  speed: "Speed",
  cadence: "Cadence",
  elevation: "Elevation",
  intervals: "Intervals",
  rounds: "Rounds",
  work_duration: "Work Time",
  rest_duration: "Rest Time",
  heart_rate: "Heart Rate",
  perceived_exertion: "RPE (1–10)",
};

export const SESSION_STATUS_LABELS: Record<ActivitySessionStatus, string> = {
  in_progress: "In Progress",
  completed: "Completed",
  abandoned: "Abandoned",
};

export function supportsMetric(
  supportedMetrics: readonly SupportedActivityMetric[],
  metric: SupportedActivityMetric
): boolean {
  return supportedMetrics.includes(metric);
}

export function requiresIntervalDetails(
  trackingProfile: TrackingProfile,
  supportedMetrics: readonly SupportedActivityMetric[]
): boolean {
  return (
    trackingProfile === "interval_cardio" &&
    supportedMetrics.includes("intervals")
  );
}

export function requiresRoundDetails(
  trackingProfile: TrackingProfile,
  supportedMetrics: readonly SupportedActivityMetric[]
): boolean {
  return (
    trackingProfile === "round_based_conditioning" &&
    supportedMetrics.includes("rounds")
  );
}

export function computeElapsedSecondsFromStart(
  startedAtIso: string,
  nowMs: number = Date.now()
): number {
  const startMs = new Date(startedAtIso).getTime();
  if (Number.isNaN(startMs)) return 0;
  return Math.max(0, Math.floor((nowMs - startMs) / 1000));
}

export function formatDurationClock(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(clamped / 3600);
  const minutes = Math.floor((clamped % 3600) / 60);
  const seconds = clamped % 60;

  const pad = (n: number) => String(n).padStart(2, "0");
  if (hours > 0) {
    return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
  }
  return `${pad(minutes)}:${pad(seconds)}`;
}

export function formatDurationHuman(totalSeconds: number | null | undefined): string {
  if (totalSeconds === null || totalSeconds === undefined || totalSeconds < 0) {
    return "—";
  }
  const rounded = Math.round(totalSeconds);
  if (rounded < 60) return `${rounded}s`;
  const hours = Math.floor(rounded / 3600);
  const minutes = Math.floor((rounded % 3600) / 60);
  const seconds = rounded % 60;
  if (hours === 0) {
    return seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`;
  }
  return `${hours}h ${String(minutes).padStart(2, "0")}m`;
}

export function formatDistanceMeters(meters: number | undefined): string {
  if (meters === undefined || Number.isNaN(meters)) return "—";
  if (meters >= 1000) {
    return `${(meters / 1000).toFixed(2)} km`;
  }
  return `${Math.round(meters)} m`;
}

export function formatPaceSecondsPerKm(paceSecondsPerKm: number): string {
  const rounded = Math.max(0, Math.round(paceSecondsPerKm));
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  return `${mins}:${String(secs).padStart(2, "0")} /km`;
}

export function formatSpeedMetersPerSecond(speedMps: number): string {
  const kmh = speedMps * 3.6;
  return `${kmh.toFixed(1)} km/h (${speedMps.toFixed(2)} m/s)`;
}

export function groupActivitiesByType(
  activities: readonly ActivityDefinition[]
): Array<{
  activityType: CatalogActivityType;
  label: string;
  items: ActivityDefinition[];
}> {
  return CATALOG_ACTIVITY_TYPES.map((activityType) => ({
    activityType,
    label: ACTIVITY_TYPE_LABELS[activityType],
    items: activities.filter((item) => item.activityType === activityType),
  })).filter((group) => group.items.length > 0);
}

export function toLocalDateTimeInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate()
  )}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export interface ActivityIntervalFormRow {
  workDurationSeconds: string;
  restDurationSeconds: string;
  distanceMeters: string;
  perceivedExertion: string;
}

export interface ActivityRoundFormRow {
  durationSeconds: string;
  restDurationSeconds: string;
  perceivedExertion: string;
}

export interface ActivityMeasurementsFormState {
  startedAtLocal: string;
  durationMinutes: string;
  durationSecondsPart: string;
  distanceMeters: string;
  steps: string;
  elevationGainMeters: string;
  averageCadencePerMinute: string;
  averageHeartRateBpm: string;
  maximumHeartRateBpm: string;
  perceivedExertion: string;
  intervals: ActivityIntervalFormRow[];
  rounds: ActivityRoundFormRow[];
  notes: string;
}

export function createDefaultActivityMeasurementsFormState(
  activity?: Pick<ActivityDefinition, "trackingProfile" | "supportedMetrics"> | null,
  nowMs: number = Date.now()
): ActivityMeasurementsFormState {
  const oneHourAgo = new Date(nowMs - 60 * 60 * 1000);
  const needsIntervals =
    activity !== undefined &&
    activity !== null &&
    requiresIntervalDetails(activity.trackingProfile, activity.supportedMetrics);
  const needsRounds =
    activity !== undefined &&
    activity !== null &&
    requiresRoundDetails(activity.trackingProfile, activity.supportedMetrics);

  return {
    startedAtLocal: toLocalDateTimeInputValue(oneHourAgo),
    durationMinutes: "30",
    durationSecondsPart: "0",
    distanceMeters: "",
    steps: "",
    elevationGainMeters: "",
    averageCadencePerMinute: "",
    averageHeartRateBpm: "",
    maximumHeartRateBpm: "",
    perceivedExertion: "",
    intervals: needsIntervals
      ? [{ workDurationSeconds: "30", restDurationSeconds: "60", distanceMeters: "", perceivedExertion: "" }]
      : [],
    rounds: needsRounds
      ? [{ durationSeconds: "180", restDurationSeconds: "60", perceivedExertion: "" }]
      : [],
    notes: "",
  };
}

function parseStrictNonNegativeFloat(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num < 0) return Number.NaN;
  return num;
}

function parseStrictInteger(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const num = Number(trimmed);
  if (!Number.isFinite(num) || !Number.isInteger(num)) return Number.NaN;
  return num;
}

export type ActivityFormValidationResult =
  | {
      ok: true;
      mode: "live_complete";
      payload: CompleteActivitySessionRequest;
    }
  | {
      ok: true;
      mode: "manual_log";
      payload: CreateManualActivitySessionRequest;
    }
  | {
      ok: false;
      errors: Record<string, string>;
    };

export function validateAndBuildActivitySessionPayload(params: {
  activity: Pick<
    ActivityDefinition,
    "slug" | "trackingProfile" | "supportedMetrics"
  >;
  mode: "live_complete" | "manual_log";
  form: ActivityMeasurementsFormState;
  nowMs?: number;
}): ActivityFormValidationResult {
  const { activity, mode, form, nowMs = Date.now() } = params;
  const errors: Record<string, string> = {};
  const supported = activity.supportedMetrics;

  const trimmedNotes = form.notes.trim();
  if (trimmedNotes.length > MAX_ACTIVITY_NOTES_LENGTH) {
    errors.notes = `Notes cannot exceed ${MAX_ACTIVITY_NOTES_LENGTH} characters`;
  }

  let parsedStartedAtIso = "";
  let totalDurationSeconds = 0;

  if (mode === "manual_log") {
    if (!form.startedAtLocal.trim()) {
      errors.startedAtLocal = "Start date and time is required";
    } else {
      const startDate = new Date(form.startedAtLocal);
      if (Number.isNaN(startDate.getTime())) {
        errors.startedAtLocal = "Enter a valid start date and time";
      } else if (startDate.getTime() < MIN_HISTORICAL_LOG_MS) {
        errors.startedAtLocal = "Start date cannot be earlier than Jan 1, 2000";
      } else if (startDate.getTime() > nowMs) {
        errors.startedAtLocal = "Start time cannot be in the future";
      } else {
        parsedStartedAtIso = startDate.toISOString();
      }
    }

    const mins = form.durationMinutes.trim() === "" ? 0 : parseStrictInteger(form.durationMinutes);
    const secs =
      form.durationSecondsPart.trim() === "" ? 0 : parseStrictInteger(form.durationSecondsPart);

    if (Number.isNaN(mins) || Number.isNaN(secs) || (mins ?? 0) < 0 || (secs ?? 0) < 0) {
      errors.duration = "Duration minutes and seconds must be non-negative whole numbers";
    } else {
      totalDurationSeconds = (mins ?? 0) * 60 + (secs ?? 0);
      if (
        totalDurationSeconds < MIN_ACTIVITY_DURATION_SECONDS ||
        totalDurationSeconds > MAX_ACTIVITY_DURATION_SECONDS
      ) {
        errors.duration = `Total duration must be between 1 second and ${
          MAX_ACTIVITY_DURATION_SECONDS / 3600
        } hours`;
      } else if (parsedStartedAtIso) {
        const completedAtMs =
          new Date(parsedStartedAtIso).getTime() + totalDurationSeconds * 1000;
        if (completedAtMs > nowMs) {
          errors.duration = "Start time plus duration cannot end in the future";
        }
      }
    }
  }

  const metrics: ActivitySessionMetrics = {};

  if (supportsMetric(supported, "distance")) {
    const distance = parseStrictNonNegativeFloat(form.distanceMeters);
    if (Number.isNaN(distance)) {
      errors.distanceMeters = "Distance must be a non-negative number";
    } else if (distance !== null) {
      if (distance > MAX_ACTIVITY_DISTANCE_METERS) {
        errors.distanceMeters = `Distance cannot exceed ${MAX_ACTIVITY_DISTANCE_METERS} meters`;
      } else {
        metrics.distanceMeters = distance;
      }
    }
  }

  if (supportsMetric(supported, "steps")) {
    const steps = parseStrictInteger(form.steps);
    if (Number.isNaN(steps) || (steps !== null && steps < 0)) {
      errors.steps = "Steps must be a non-negative integer";
    } else if (steps !== null) {
      if (steps > MAX_ACTIVITY_STEPS) {
        errors.steps = `Steps cannot exceed ${MAX_ACTIVITY_STEPS}`;
      } else {
        metrics.steps = steps;
      }
    }
  }

  if (supportsMetric(supported, "elevation")) {
    const elevation = parseStrictNonNegativeFloat(form.elevationGainMeters);
    if (Number.isNaN(elevation)) {
      errors.elevationGainMeters = "Elevation gain must be a non-negative number";
    } else if (elevation !== null) {
      if (elevation > MAX_ACTIVITY_ELEVATION_METERS) {
        errors.elevationGainMeters = `Elevation cannot exceed ${MAX_ACTIVITY_ELEVATION_METERS} meters`;
      } else {
        metrics.elevationGainMeters = elevation;
      }
    }
  }

  if (supportsMetric(supported, "cadence")) {
    const cadence = parseStrictInteger(form.averageCadencePerMinute);
    if (Number.isNaN(cadence)) {
      errors.averageCadencePerMinute = "Cadence must be a whole number";
    } else if (cadence !== null) {
      if (
        cadence < MIN_CADENCE_PER_MINUTE ||
        cadence > MAX_CADENCE_PER_MINUTE
      ) {
        errors.averageCadencePerMinute = `Cadence must be between ${MIN_CADENCE_PER_MINUTE} and ${MAX_CADENCE_PER_MINUTE}`;
      } else {
        metrics.averageCadencePerMinute = cadence;
      }
    }
  }

  if (supportsMetric(supported, "heart_rate")) {
    const avgHr = parseStrictInteger(form.averageHeartRateBpm);
    const maxHr = parseStrictInteger(form.maximumHeartRateBpm);

    if (Number.isNaN(avgHr)) {
      errors.averageHeartRateBpm = "Average heart rate must be an integer";
    } else if (
      avgHr !== null &&
      (avgHr < MIN_HEART_RATE_BPM || avgHr > MAX_HEART_RATE_BPM)
    ) {
      errors.averageHeartRateBpm = `Average heart rate must be between ${MIN_HEART_RATE_BPM} and ${MAX_HEART_RATE_BPM} bpm`;
    } else if (avgHr !== null) {
      metrics.averageHeartRateBpm = avgHr;
    }

    if (Number.isNaN(maxHr)) {
      errors.maximumHeartRateBpm = "Max heart rate must be an integer";
    } else if (
      maxHr !== null &&
      (maxHr < MIN_HEART_RATE_BPM || maxHr > MAX_HEART_RATE_BPM)
    ) {
      errors.maximumHeartRateBpm = `Max heart rate must be between ${MIN_HEART_RATE_BPM} and ${MAX_HEART_RATE_BPM} bpm`;
    } else if (maxHr !== null) {
      metrics.maximumHeartRateBpm = maxHr;
    }

    if (
      metrics.averageHeartRateBpm !== undefined &&
      metrics.maximumHeartRateBpm !== undefined &&
      metrics.maximumHeartRateBpm < metrics.averageHeartRateBpm
    ) {
      errors.maximumHeartRateBpm =
        "Max heart rate must be greater than or equal to average heart rate";
    }
  }

  if (supportsMetric(supported, "perceived_exertion")) {
    const rpe = parseStrictInteger(form.perceivedExertion);
    if (Number.isNaN(rpe)) {
      errors.perceivedExertion = "Perceived exertion must be a whole number (1–10)";
    } else if (rpe !== null) {
      if (rpe < MIN_PERCEIVED_EXERTION || rpe > MAX_PERCEIVED_EXERTION) {
        errors.perceivedExertion = `Perceived exertion must be between ${MIN_PERCEIVED_EXERTION} and ${MAX_PERCEIVED_EXERTION}`;
      } else {
        metrics.perceivedExertion = rpe;
      }
    }
  }

  let intervalsPayload: ActivityIntervalRecord[] | undefined;
  if (supportsMetric(supported, "intervals")) {
    if (form.intervals.length > MAX_ACTIVITY_INTERVALS) {
      errors.intervals = `Maximum of ${MAX_ACTIVITY_INTERVALS} intervals allowed`;
    } else if (
      requiresIntervalDetails(activity.trackingProfile, supported) &&
      form.intervals.length === 0
    ) {
      errors.intervals = "At least one interval record is required";
    } else if (form.intervals.length > 0) {
      const parsedIntervals: ActivityIntervalRecord[] = [];
      form.intervals.forEach((row, idx) => {
        const work = parseStrictInteger(row.workDurationSeconds);
        const rest = parseStrictInteger(row.restDurationSeconds);

        if (
          work === null ||
          Number.isNaN(work) ||
          work < MIN_ACTIVITY_DURATION_SECONDS ||
          work > MAX_ACTIVITY_DURATION_SECONDS
        ) {
          errors[`intervals.${idx}.workDurationSeconds`] =
            "Work duration must be an integer >= 1 second";
        }
        if (
          rest === null ||
          Number.isNaN(rest) ||
          rest < 0 ||
          rest > MAX_ACTIVITY_DURATION_SECONDS
        ) {
          errors[`intervals.${idx}.restDurationSeconds`] =
            "Rest duration must be an integer >= 0 seconds";
        }

        const item: ActivityIntervalRecord = {
          sequence: idx + 1,
          workDurationSeconds: work ?? 0,
          restDurationSeconds: rest ?? 0,
        };

        if (supportsMetric(supported, "distance")) {
          const dist = parseStrictNonNegativeFloat(row.distanceMeters);
          if (Number.isNaN(dist)) {
            errors[`intervals.${idx}.distanceMeters`] =
              "Interval distance must be non-negative";
          } else if (dist !== null) {
            item.distanceMeters = dist;
          }
        }

        if (supportsMetric(supported, "perceived_exertion")) {
          const rowRpe = parseStrictInteger(row.perceivedExertion);
          if (Number.isNaN(rowRpe)) {
            errors[`intervals.${idx}.perceivedExertion`] =
              "RPE must be an integer from 1 to 10";
          } else if (rowRpe !== null) {
            if (
              rowRpe < MIN_PERCEIVED_EXERTION ||
              rowRpe > MAX_PERCEIVED_EXERTION
            ) {
              errors[`intervals.${idx}.perceivedExertion`] =
                "RPE must be between 1 and 10";
            } else {
              item.perceivedExertion = rowRpe;
            }
          }
        }

        parsedIntervals.push(item);
      });
      intervalsPayload = parsedIntervals;
    }
  }

  let roundsPayload: ActivityRoundRecord[] | undefined;
  if (supportsMetric(supported, "rounds")) {
    if (form.rounds.length > MAX_ACTIVITY_ROUNDS) {
      errors.rounds = `Maximum of ${MAX_ACTIVITY_ROUNDS} rounds allowed`;
    } else if (
      requiresRoundDetails(activity.trackingProfile, supported) &&
      form.rounds.length === 0
    ) {
      errors.rounds = "At least one round record is required";
    } else if (form.rounds.length > 0) {
      const parsedRounds: ActivityRoundRecord[] = [];
      form.rounds.forEach((row, idx) => {
        const work = parseStrictInteger(row.durationSeconds);

        if (
          work === null ||
          Number.isNaN(work) ||
          work < MIN_ACTIVITY_DURATION_SECONDS ||
          work > MAX_ACTIVITY_DURATION_SECONDS
        ) {
          errors[`rounds.${idx}.durationSeconds`] =
            "Round duration must be an integer >= 1 second";
        }

        const item: ActivityRoundRecord = {
          sequence: idx + 1,
          durationSeconds: work ?? 0,
        };

        if (supportsMetric(supported, "rest_duration")) {
          const rest = parseStrictInteger(row.restDurationSeconds);
          if (Number.isNaN(rest) || (rest !== null && rest < 0)) {
            errors[`rounds.${idx}.restDurationSeconds`] =
              "Rest duration must be an integer >= 0";
          } else if (rest !== null) {
            item.restDurationSeconds = rest;
          }
        }

        if (supportsMetric(supported, "perceived_exertion")) {
          const rowRpe = parseStrictInteger(row.perceivedExertion);
          if (Number.isNaN(rowRpe)) {
            errors[`rounds.${idx}.perceivedExertion`] =
              "RPE must be an integer from 1 to 10";
          } else if (rowRpe !== null) {
            if (
              rowRpe < MIN_PERCEIVED_EXERTION ||
              rowRpe > MAX_PERCEIVED_EXERTION
            ) {
              errors[`rounds.${idx}.perceivedExertion`] =
                "RPE must be between 1 and 10";
            } else {
              item.perceivedExertion = rowRpe;
            }
          }
        }

        parsedRounds.push(item);
      });
      roundsPayload = parsedRounds;
    }
  }

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }

  if (mode === "live_complete") {
    const payload: CompleteActivitySessionRequest = {};
    if (Object.keys(metrics).length > 0) {
      payload.metrics = metrics;
    }
    if (intervalsPayload) {
      payload.intervals = intervalsPayload;
    }
    if (roundsPayload) {
      payload.rounds = roundsPayload;
    }
    if (trimmedNotes) {
      payload.notes = trimmedNotes;
    }
    return { ok: true, mode: "live_complete", payload };
  }

  const manualPayload: CreateManualActivitySessionRequest = {
    activitySlug: activity.slug,
    startedAt: parsedStartedAtIso,
    metrics: {
      durationSeconds: totalDurationSeconds,
      ...metrics,
    },
    ...(intervalsPayload ? { intervals: intervalsPayload } : {}),
    ...(roundsPayload ? { rounds: roundsPayload } : {}),
    ...(trimmedNotes ? { notes: trimmedNotes } : {}),
  };

  return { ok: true, mode: "manual_log", payload: manualPayload };
}
