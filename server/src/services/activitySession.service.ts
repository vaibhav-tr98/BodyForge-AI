import { CatalogActivityType, TrackingProfile } from "../data/activityCatalog";
import { AppError } from "../errors/AppError";
import { IActivityDefinition } from "../models/ActivityDefinition";
import {
  ActivityEntryMode,
  ActivityRecordingSource,
  ActivitySessionStatus,
  IActivityInterval,
  IActivityRound,
  IActivitySession,
  IActivitySessionMetrics,
} from "../models/ActivitySession";
import { activityRepository } from "../repositories/activity.repository";
import {
  ActivitySessionHistoryFilter,
  activitySessionRepository,
} from "../repositories/activitySession.repository";
import {
  ActivityDerivedMetrics,
  MAX_ACTIVITY_DURATION_SECONDS,
  MIN_ACTIVITY_DURATION_SECONDS,
  computeDerivedActivityMetrics,
  validateSessionMeasurementsAgainstDefinition,
} from "../utils/activitySessionMetrics";
import {
  AbandonActivitySessionInput,
  CompleteActivitySessionInput,
  CreateManualActivitySessionBody,
  StartActivitySessionInput,
} from "../validation/activitySession.validation";

export interface SafeActivitySession {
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
  startedAt: Date;
  completedAt: Date | null;
  abandonedAt: Date | null;
  durationSeconds: number | null;
  metrics?: IActivitySessionMetrics;
  intervals?: IActivityInterval[];
  rounds?: IActivityRound[];
  derivedMetrics?: ActivityDerivedMetrics;
  notes?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface PaginatedSafeActivitySessions {
  sessions: SafeActivitySession[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

const sanitizeMetricsCopy = (
  metrics?: IActivitySessionMetrics
): IActivitySessionMetrics | undefined => {
  if (!metrics) return undefined;

  const cleaned: IActivitySessionMetrics = {};
  if (metrics.distanceMeters !== undefined) {
    cleaned.distanceMeters = metrics.distanceMeters;
  }
  if (metrics.steps !== undefined) {
    cleaned.steps = metrics.steps;
  }
  if (metrics.elevationGainMeters !== undefined) {
    cleaned.elevationGainMeters = metrics.elevationGainMeters;
  }
  if (metrics.averageCadencePerMinute !== undefined) {
    cleaned.averageCadencePerMinute = metrics.averageCadencePerMinute;
  }
  if (metrics.averageHeartRateBpm !== undefined) {
    cleaned.averageHeartRateBpm = metrics.averageHeartRateBpm;
  }
  if (metrics.maximumHeartRateBpm !== undefined) {
    cleaned.maximumHeartRateBpm = metrics.maximumHeartRateBpm;
  }
  if (metrics.perceivedExertion !== undefined) {
    cleaned.perceivedExertion = metrics.perceivedExertion;
  }

  return Object.keys(cleaned).length > 0 ? cleaned : undefined;
};

const sanitizeIntervalsCopy = (
  intervals?: ReadonlyArray<IActivityInterval>
): IActivityInterval[] | undefined => {
  if (!intervals || intervals.length === 0) return undefined;
  return intervals.map((item) => ({
    sequence: item.sequence,
    workDurationSeconds: item.workDurationSeconds,
    restDurationSeconds: item.restDurationSeconds,
    ...(item.distanceMeters !== undefined
      ? { distanceMeters: item.distanceMeters }
      : {}),
    ...(item.perceivedExertion !== undefined
      ? { perceivedExertion: item.perceivedExertion }
      : {}),
  }));
};

const sanitizeRoundsCopy = (
  rounds?: ReadonlyArray<IActivityRound>
): IActivityRound[] | undefined => {
  if (!rounds || rounds.length === 0) return undefined;
  return rounds.map((item) => ({
    sequence: item.sequence,
    durationSeconds: item.durationSeconds,
    ...(item.restDurationSeconds !== undefined
      ? { restDurationSeconds: item.restDurationSeconds }
      : {}),
    ...(item.perceivedExertion !== undefined
      ? { perceivedExertion: item.perceivedExertion }
      : {}),
  }));
};

export const toSafeActivitySession = (
  session: IActivitySession
): SafeActivitySession => {
  const safeMetrics = sanitizeMetricsCopy(session.metrics);
  const safeIntervals = sanitizeIntervalsCopy(session.intervals);
  const safeRounds = sanitizeRoundsCopy(session.rounds);
  const derivedMetrics = computeDerivedActivityMetrics({
    durationSeconds: session.durationSeconds,
    metrics: safeMetrics,
    intervals: safeIntervals,
    rounds: safeRounds,
  });

  const dto: SafeActivitySession = {
    id: session._id.toString(),
    userId: session.userId.toString(),
    activityDefinitionId: session.activityDefinitionId.toString(),
    activitySlug: session.activitySlug,
    activityName: session.activityName,
    activityType: session.activityType,
    trackingProfile: session.trackingProfile,
    entryMode: session.entryMode,
    recordingSource: session.recordingSource,
    status: session.status,
    startedAt: session.startedAt,
    completedAt: session.completedAt ?? null,
    abandonedAt: session.abandonedAt ?? null,
    durationSeconds: session.durationSeconds ?? null,
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
  };

  if (safeMetrics) {
    dto.metrics = safeMetrics;
  }
  if (safeIntervals) {
    dto.intervals = safeIntervals;
  }
  if (safeRounds) {
    dto.rounds = safeRounds;
  }
  if (derivedMetrics) {
    dto.derivedMetrics = derivedMetrics;
  }
  if (session.notes !== undefined) {
    dto.notes = session.notes;
  }

  return dto;
};

class ActivitySessionService {
  private async resolveActiveActivityDefinition(
    activitySlug: string
  ): Promise<IActivityDefinition> {
    const definition = await activityRepository.findBySlug(activitySlug);
    if (!definition) {
      throw new AppError(
        `Activity definition "${activitySlug}" not found`,
        404,
        true,
        "ERR_ACTIVITY_NOT_FOUND"
      );
    }

    if (!definition.isActive) {
      throw new AppError(
        `Activity "${activitySlug}" is inactive and unavailable`,
        400,
        true,
        "ERR_ACTIVITY_INACTIVE"
      );
    }

    return definition;
  }

  async startSession(
    userId: string,
    input: StartActivitySessionInput
  ): Promise<SafeActivitySession> {
    const definition = await this.resolveActiveActivityDefinition(
      input.activitySlug
    );

    const session = await activitySessionRepository.createLiveSession({
      userId,
      activityDefinitionId: definition._id,
      activitySlug: definition.slug,
      activityName: definition.name,
      activityType: definition.activityType,
      trackingProfile: definition.trackingProfile,
      startedAt: new Date(),
    });

    return toSafeActivitySession(session);
  }

  async completeSession(
    sessionId: string,
    userId: string,
    input: CompleteActivitySessionInput
  ): Promise<SafeActivitySession> {
    const session = await activitySessionRepository.findByIdAndUser(
      sessionId,
      userId
    );
    if (!session) {
      throw new AppError(
        "Activity session not found",
        404,
        true,
        "ERR_ACTIVITY_SESSION_NOT_FOUND"
      );
    }

    if (session.status !== "in_progress") {
      throw new AppError(
        `Activity session is already ${session.status} and cannot be completed`,
        409,
        true,
        "ERR_SESSION_LIFECYCLE_CONFLICT"
      );
    }

    const definition = await activityRepository.findById(
      session.activityDefinitionId.toString()
    );
    if (!definition) {
      throw new AppError(
        "Referenced activity definition no longer exists",
        404,
        true,
        "ERR_ACTIVITY_NOT_FOUND"
      );
    }

    const completedAt = new Date();
    const rawElapsedSeconds = Math.round(
      (completedAt.getTime() - session.startedAt.getTime()) / 1000
    );

    if (rawElapsedSeconds > MAX_ACTIVITY_DURATION_SECONDS) {
      throw new AppError(
        `Elapsed duration exceeds maximum allowed session length of ${MAX_ACTIVITY_DURATION_SECONDS} seconds`,
        400,
        true,
        "ERR_INVALID_ACTIVITY_DURATION"
      );
    }

    const durationSeconds = Math.max(
      MIN_ACTIVITY_DURATION_SECONDS,
      rawElapsedSeconds
    );

    const sanitizedMetrics = sanitizeMetricsCopy(
      input.metrics as IActivitySessionMetrics | undefined
    );

    validateSessionMeasurementsAgainstDefinition(
      {
        slug: definition.slug,
        trackingProfile: session.trackingProfile,
        supportedMetrics: definition.supportedMetrics,
      },
      {
        durationSeconds,
        metrics: sanitizedMetrics,
        intervals: input.intervals,
        rounds: input.rounds,
      }
    );

    const completedSession =
      await activitySessionRepository.completeLiveSessionAtomic(
        sessionId,
        userId,
        {
          completedAt,
          durationSeconds,
          metrics: sanitizedMetrics,
          intervals: input.intervals,
          rounds: input.rounds,
          notes: input.notes,
        }
      );

    if (!completedSession) {
      const latest = await activitySessionRepository.findByIdAndUser(
        sessionId,
        userId
      );
      if (!latest) {
        throw new AppError(
          "Activity session not found",
          404,
          true,
          "ERR_ACTIVITY_SESSION_NOT_FOUND"
        );
      }
      throw new AppError(
        `Activity session is already ${latest.status} and cannot be completed`,
        409,
        true,
        "ERR_SESSION_LIFECYCLE_CONFLICT"
      );
    }

    return toSafeActivitySession(completedSession);
  }

  async abandonSession(
    sessionId: string,
    userId: string,
    input: AbandonActivitySessionInput
  ): Promise<SafeActivitySession> {
    const session = await activitySessionRepository.findByIdAndUser(
      sessionId,
      userId
    );
    if (!session) {
      throw new AppError(
        "Activity session not found",
        404,
        true,
        "ERR_ACTIVITY_SESSION_NOT_FOUND"
      );
    }

    if (session.status !== "in_progress") {
      throw new AppError(
        `Activity session is already ${session.status} and cannot be abandoned`,
        409,
        true,
        "ERR_SESSION_LIFECYCLE_CONFLICT"
      );
    }

    const abandonedSession =
      await activitySessionRepository.abandonLiveSessionAtomic(
        sessionId,
        userId,
        new Date(),
        input.notes
      );

    if (!abandonedSession) {
      const latest = await activitySessionRepository.findByIdAndUser(
        sessionId,
        userId
      );
      if (!latest) {
        throw new AppError(
          "Activity session not found",
          404,
          true,
          "ERR_ACTIVITY_SESSION_NOT_FOUND"
        );
      }
      throw new AppError(
        `Activity session is already ${latest.status} and cannot be abandoned`,
        409,
        true,
        "ERR_SESSION_LIFECYCLE_CONFLICT"
      );
    }

    return toSafeActivitySession(abandonedSession);
  }

  async logManualSession(
    userId: string,
    input: CreateManualActivitySessionBody
  ): Promise<SafeActivitySession> {
    const definition = await this.resolveActiveActivityDefinition(
      input.activitySlug
    );

    const startedAt = new Date(input.startedAt);
    const { durationSeconds, ...rawExtraMetrics } = input.metrics;
    const sanitizedMetrics = sanitizeMetricsCopy(rawExtraMetrics);

    validateSessionMeasurementsAgainstDefinition(
      {
        slug: definition.slug,
        trackingProfile: definition.trackingProfile,
        supportedMetrics: definition.supportedMetrics,
      },
      {
        durationSeconds,
        metrics: sanitizedMetrics,
        intervals: input.intervals,
        rounds: input.rounds,
      }
    );

    const completedAt = new Date(startedAt.getTime() + durationSeconds * 1000);
    if (completedAt.getTime() > Date.now()) {
      throw new AppError(
        "Computed completedAt (startedAt + durationSeconds) cannot be in the future",
        400,
        true,
        "ERR_INVALID_ACTIVITY_TIMESTAMPS"
      );
    }

    const created =
      await activitySessionRepository.createManualCompletedSession({
        userId,
        activityDefinitionId: definition._id,
        activitySlug: definition.slug,
        activityName: definition.name,
        activityType: definition.activityType,
        trackingProfile: definition.trackingProfile,
        startedAt,
        completedAt,
        durationSeconds,
        metrics: sanitizedMetrics,
        intervals: input.intervals,
        rounds: input.rounds,
        notes: input.notes,
      });

    return toSafeActivitySession(created);
  }

  async getHistory(
    params: ActivitySessionHistoryFilter
  ): Promise<PaginatedSafeActivitySessions> {
    const result = await activitySessionRepository.findHistoryByUser(params);

    return {
      sessions: result.sessions.map(toSafeActivitySession),
      total: result.total,
      page: result.page,
      limit: result.limit,
      totalPages: result.totalPages,
    };
  }

  async getSessionById(
    sessionId: string,
    userId: string
  ): Promise<SafeActivitySession> {
    const session = await activitySessionRepository.findByIdAndUser(
      sessionId,
      userId
    );
    if (!session) {
      throw new AppError(
        "Activity session not found",
        404,
        true,
        "ERR_ACTIVITY_SESSION_NOT_FOUND"
      );
    }

    return toSafeActivitySession(session);
  }
}

export const activitySessionService = new ActivitySessionService();
export default activitySessionService;
