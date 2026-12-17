import { api } from "./api";
import type { ApiResponse } from "../types";
import type {
  AbandonActivitySessionRequest,
  ActivitySession,
  ActivitySessionHistoryFilters,
  CompleteActivitySessionRequest,
  CreateManualActivitySessionRequest,
  PaginatedActivitySessions,
  StartActivitySessionRequest,
} from "../types/activity";

export const ACTIVITY_SESSION_QUERY_KEYS = {
  all: ["activitySessions"] as const,
  inProgress: () => ["activitySessions", "inProgress"] as const,
  history: (filters: ActivitySessionHistoryFilters = {}) =>
    [
      "activitySessions",
      "history",
      {
        activityType: filters.activityType || "",
        activitySlug: filters.activitySlug?.trim() || "",
        status: filters.status || "",
        from: filters.from?.trim() || "",
        to: filters.to?.trim() || "",
        page: filters.page ?? 1,
        limit: filters.limit ?? 10,
      },
    ] as const,
  detail: (id: string) => ["activitySessions", "detail", id] as const,
};

export function buildActivitySessionHistoryParams(
  filters: ActivitySessionHistoryFilters = {}
): URLSearchParams {
  const sp = new URLSearchParams();

  if (filters.activityType) {
    sp.set("activityType", filters.activityType);
  }

  const slug = filters.activitySlug?.trim();
  if (slug) {
    sp.set("activitySlug", slug);
  }

  if (filters.status) {
    sp.set("status", filters.status);
  }

  const from = filters.from?.trim();
  if (from) {
    sp.set("from", from);
  }

  const to = filters.to?.trim();
  if (to) {
    sp.set("to", to);
  }

  if (filters.page !== undefined) {
    sp.set("page", String(filters.page));
  }

  if (filters.limit !== undefined) {
    sp.set("limit", String(filters.limit));
  }

  return sp;
}

export async function startActivitySession(
  payload: StartActivitySessionRequest
): Promise<ActivitySession> {
  const { data } = await api.post<ApiResponse<{ session: ActivitySession }>>(
    "/api/activity-sessions/start",
    { activitySlug: payload.activitySlug }
  );
  if (!data.data?.session) {
    throw new Error(data.message ?? "Failed to start activity session");
  }
  return data.data.session;
}

export async function completeActivitySession(
  id: string,
  payload: CompleteActivitySessionRequest = {}
): Promise<ActivitySession> {
  // Never transmit elapsed durationSeconds when completing a live session
  const sanitizedMetrics = payload.metrics
    ? {
        ...(payload.metrics.distanceMeters !== undefined
          ? { distanceMeters: payload.metrics.distanceMeters }
          : {}),
        ...(payload.metrics.steps !== undefined
          ? { steps: payload.metrics.steps }
          : {}),
        ...(payload.metrics.elevationGainMeters !== undefined
          ? { elevationGainMeters: payload.metrics.elevationGainMeters }
          : {}),
        ...(payload.metrics.averageCadencePerMinute !== undefined
          ? {
              averageCadencePerMinute: payload.metrics.averageCadencePerMinute,
            }
          : {}),
        ...(payload.metrics.averageHeartRateBpm !== undefined
          ? { averageHeartRateBpm: payload.metrics.averageHeartRateBpm }
          : {}),
        ...(payload.metrics.maximumHeartRateBpm !== undefined
          ? { maximumHeartRateBpm: payload.metrics.maximumHeartRateBpm }
          : {}),
        ...(payload.metrics.perceivedExertion !== undefined
          ? { perceivedExertion: payload.metrics.perceivedExertion }
          : {}),
      }
    : undefined;

  const body: CompleteActivitySessionRequest = {
    ...(sanitizedMetrics && Object.keys(sanitizedMetrics).length > 0
      ? { metrics: sanitizedMetrics }
      : {}),
    ...(payload.intervals !== undefined
      ? { intervals: payload.intervals }
      : {}),
    ...(payload.rounds !== undefined ? { rounds: payload.rounds } : {}),
    ...(payload.notes !== undefined && payload.notes.trim() !== ""
      ? { notes: payload.notes.trim() }
      : {}),
  };

  const { data } = await api.post<ApiResponse<{ session: ActivitySession }>>(
    `/api/activity-sessions/${id}/complete`,
    body
  );
  if (!data.data?.session) {
    throw new Error(data.message ?? "Failed to complete activity session");
  }
  return data.data.session;
}

export async function abandonActivitySession(
  id: string,
  payload: AbandonActivitySessionRequest = {}
): Promise<ActivitySession> {
  const body: AbandonActivitySessionRequest =
    payload.notes !== undefined && payload.notes.trim() !== ""
      ? { notes: payload.notes.trim() }
      : {};

  const { data } = await api.post<ApiResponse<{ session: ActivitySession }>>(
    `/api/activity-sessions/${id}/abandon`,
    body
  );
  if (!data.data?.session) {
    throw new Error(data.message ?? "Failed to abandon activity session");
  }
  return data.data.session;
}

export async function createManualActivitySession(
  payload: CreateManualActivitySessionRequest
): Promise<ActivitySession> {
  const { data } = await api.post<ApiResponse<{ session: ActivitySession }>>(
    "/api/activity-sessions",
    payload
  );
  if (!data.data?.session) {
    throw new Error(data.message ?? "Failed to log activity session");
  }
  return data.data.session;
}

export async function getActivitySessions(
  filters: ActivitySessionHistoryFilters = {}
): Promise<PaginatedActivitySessions> {
  const queryString = buildActivitySessionHistoryParams(filters).toString();
  const url = queryString
    ? `/api/activity-sessions?${queryString}`
    : "/api/activity-sessions";

  const { data } = await api.get<ApiResponse<PaginatedActivitySessions>>(url);
  if (!data.data) {
    throw new Error(data.message ?? "Failed to retrieve activity history");
  }
  return data.data;
}

export async function getInProgressActivitySessions(): Promise<PaginatedActivitySessions> {
  return getActivitySessions({
    status: "in_progress",
    page: 1,
    limit: 50,
  });
}

export async function getActivitySessionById(
  id: string
): Promise<ActivitySession> {
  const { data } = await api.get<ApiResponse<{ session: ActivitySession }>>(
    `/api/activity-sessions/${id}`
  );
  if (!data.data?.session) {
    throw new Error(data.message ?? "Failed to retrieve activity session");
  }
  return data.data.session;
}
