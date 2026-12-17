import { api } from "./api";
import type { ApiResponse } from "../types";
import type {
  ActivityCatalogueFilters,
  CatalogActivityType,
  PaginatedActivities,
  TrackingProfile,
} from "../types/activity";

export function buildActivitySearchParams(
  filters: ActivityCatalogueFilters = {}
): URLSearchParams {
  const sp = new URLSearchParams();

  if (filters.activityType) {
    sp.set("activityType", filters.activityType);
  }

  if (filters.trackingProfile) {
    sp.set("trackingProfile", filters.trackingProfile);
  }

  const trimmedQuery = filters.q?.trim();
  if (trimmedQuery) {
    sp.set("q", trimmedQuery);
  }

  if (filters.page !== undefined) {
    sp.set("page", String(filters.page));
  }

  if (filters.limit !== undefined) {
    sp.set("limit", String(filters.limit));
  }

  return sp;
}

export function buildActivityQueryKey(filters: ActivityCatalogueFilters = {}) {
  return [
    "activities",
    "catalog",
    {
      activityType: filters.activityType || "",
      trackingProfile: filters.trackingProfile || "",
      q: filters.q?.trim() || "",
      page: filters.page ?? 1,
      limit: filters.limit ?? 50,
    },
  ] as const;
}

export async function getActivities(
  filters: ActivityCatalogueFilters = {}
): Promise<PaginatedActivities> {
  const queryString = buildActivitySearchParams(filters).toString();
  const url = queryString ? `/api/activities?${queryString}` : "/api/activities";

  const { data } = await api.get<ApiResponse<PaginatedActivities>>(url);
  if (!data.data) {
    throw new Error(data.message ?? "Failed to retrieve activity catalogue");
  }
  return data.data;
}

export async function searchActivities(
  q: string,
  extraFilters: Omit<ActivityCatalogueFilters, "q"> = {}
): Promise<PaginatedActivities> {
  return getActivities({ ...extraFilters, q });
}

export async function getActivitiesByType(
  activityType: CatalogActivityType,
  extraFilters: Omit<ActivityCatalogueFilters, "activityType"> = {}
): Promise<PaginatedActivities> {
  return getActivities({ ...extraFilters, activityType });
}

export async function getActivitiesByTrackingProfile(
  trackingProfile: TrackingProfile,
  extraFilters: Omit<ActivityCatalogueFilters, "trackingProfile"> = {}
): Promise<PaginatedActivities> {
  return getActivities({ ...extraFilters, trackingProfile });
}
