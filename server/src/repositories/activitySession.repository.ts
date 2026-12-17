import mongoose from "mongoose";
import { CatalogActivityType } from "../data/activityCatalog";
import ActivitySession, {
  ActivityEntryMode,
  ActivityRecordingSource,
  ActivitySessionStatus,
  IActivityInterval,
  IActivityRound,
  IActivitySession,
  IActivitySessionMetrics,
} from "../models/ActivitySession";

export interface CreateLiveActivitySessionInput {
  userId: string;
  activityDefinitionId: mongoose.Types.ObjectId;
  activitySlug: string;
  activityName: string;
  activityType: CatalogActivityType;
  trackingProfile: IActivitySession["trackingProfile"];
  startedAt: Date;
}

export interface CreateManualActivitySessionInput {
  userId: string;
  activityDefinitionId: mongoose.Types.ObjectId;
  activitySlug: string;
  activityName: string;
  activityType: CatalogActivityType;
  trackingProfile: IActivitySession["trackingProfile"];
  startedAt: Date;
  completedAt: Date;
  durationSeconds: number;
  metrics?: IActivitySessionMetrics;
  intervals?: IActivityInterval[];
  rounds?: IActivityRound[];
  notes?: string;
}

export interface CompleteLiveActivitySessionUpdate {
  completedAt: Date;
  durationSeconds: number;
  metrics?: IActivitySessionMetrics;
  intervals?: IActivityInterval[];
  rounds?: IActivityRound[];
  notes?: string;
}

export interface ActivitySessionHistoryFilter {
  userId: string;
  activityType?: CatalogActivityType;
  activitySlug?: string;
  status?: ActivitySessionStatus;
  from?: Date;
  to?: Date;
  page: number;
  limit: number;
}

export interface PaginatedActivitySessions {
  sessions: IActivitySession[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

class ActivitySessionRepository {
  async createLiveSession(
    data: CreateLiveActivitySessionInput
  ): Promise<IActivitySession> {
    const entryMode: ActivityEntryMode = "live";
    const recordingSource: ActivityRecordingSource = "manual";

    const session = new ActivitySession({
      userId: new mongoose.Types.ObjectId(data.userId),
      activityDefinitionId: data.activityDefinitionId,
      activitySlug: data.activitySlug,
      activityName: data.activityName,
      activityType: data.activityType,
      trackingProfile: data.trackingProfile,
      entryMode,
      recordingSource,
      status: "in_progress",
      startedAt: data.startedAt,
      completedAt: null,
      abandonedAt: null,
      durationSeconds: null,
    });

    return await session.save();
  }

  async createManualCompletedSession(
    data: CreateManualActivitySessionInput
  ): Promise<IActivitySession> {
    const entryMode: ActivityEntryMode = "manual_log";
    const recordingSource: ActivityRecordingSource = "manual";

    const session = new ActivitySession({
      userId: new mongoose.Types.ObjectId(data.userId),
      activityDefinitionId: data.activityDefinitionId,
      activitySlug: data.activitySlug,
      activityName: data.activityName,
      activityType: data.activityType,
      trackingProfile: data.trackingProfile,
      entryMode,
      recordingSource,
      status: "completed",
      startedAt: data.startedAt,
      completedAt: data.completedAt,
      abandonedAt: null,
      durationSeconds: data.durationSeconds,
      ...(data.metrics && Object.keys(data.metrics).length > 0
        ? { metrics: data.metrics }
        : {}),
      ...(data.intervals !== undefined ? { intervals: data.intervals } : {}),
      ...(data.rounds !== undefined ? { rounds: data.rounds } : {}),
      ...(data.notes !== undefined ? { notes: data.notes } : {}),
    });

    return await session.save();
  }

  async findByIdAndUser(
    sessionId: string,
    userId: string
  ): Promise<IActivitySession | null> {
    return await ActivitySession.findOne({
      _id: sessionId,
      userId: new mongoose.Types.ObjectId(userId),
    }).exec();
  }

  async completeLiveSessionAtomic(
    sessionId: string,
    userId: string,
    update: CompleteLiveActivitySessionUpdate
  ): Promise<IActivitySession | null> {
    const setFields: Record<string, unknown> = {
      status: "completed",
      completedAt: update.completedAt,
      durationSeconds: update.durationSeconds,
    };

    if (update.metrics && Object.keys(update.metrics).length > 0) {
      setFields.metrics = update.metrics;
    }
    if (update.intervals !== undefined) {
      setFields.intervals = update.intervals;
    }
    if (update.rounds !== undefined) {
      setFields.rounds = update.rounds;
    }
    if (update.notes !== undefined) {
      setFields.notes = update.notes;
    }

    return await ActivitySession.findOneAndUpdate(
      {
        _id: sessionId,
        userId: new mongoose.Types.ObjectId(userId),
        status: "in_progress",
      },
      { $set: setFields },
      { new: true, runValidators: true }
    ).exec();
  }

  async abandonLiveSessionAtomic(
    sessionId: string,
    userId: string,
    abandonedAt: Date,
    notes?: string
  ): Promise<IActivitySession | null> {
    const setFields: Record<string, unknown> = {
      status: "abandoned",
      abandonedAt,
    };

    if (notes !== undefined) {
      setFields.notes = notes;
    }

    return await ActivitySession.findOneAndUpdate(
      {
        _id: sessionId,
        userId: new mongoose.Types.ObjectId(userId),
        status: "in_progress",
      },
      { $set: setFields },
      { new: true, runValidators: true }
    ).exec();
  }

  async findHistoryByUser(
    params: ActivitySessionHistoryFilter
  ): Promise<PaginatedActivitySessions> {
    const {
      userId,
      activityType,
      activitySlug,
      status,
      from,
      to,
      page,
      limit,
    } = params;

    const query: Record<string, unknown> = {
      userId: new mongoose.Types.ObjectId(userId),
    };

    if (activityType) {
      query.activityType = activityType;
    }
    if (activitySlug) {
      query.activitySlug = activitySlug;
    }
    if (status) {
      query.status = status;
    }
    if (from || to) {
      const dateRange: Record<string, Date> = {};
      if (from) dateRange.$gte = from;
      if (to) dateRange.$lte = to;
      query.startedAt = dateRange;
    }

    const skip = (page - 1) * limit;

    const [sessions, total] = await Promise.all([
      ActivitySession.find(query)
        .sort({ startedAt: -1, _id: -1 })
        .skip(skip)
        .limit(limit)
        .exec(),
      ActivitySession.countDocuments(query),
    ]);

    return {
      sessions,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }
}

export const activitySessionRepository = new ActivitySessionRepository();
export default activitySessionRepository;
