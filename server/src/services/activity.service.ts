import {
  ActivityInputMode,
  CatalogActivityType,
  SupportedActivityMetric,
  TrackingProfile,
} from "../data/activityCatalog";
import { IActivityDefinition } from "../models/ActivityDefinition";
import {
  ActivitySearchParams,
  activityRepository,
} from "../repositories/activity.repository";

export interface SafeActivityDefinition {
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

export interface PaginatedSafeActivities {
  activities: SafeActivityDefinition[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export const toSafeActivityDefinition = (
  activity: IActivityDefinition
): SafeActivityDefinition => {
  const dto: SafeActivityDefinition = {
    id: activity._id.toString(),
    slug: activity.slug,
    name: activity.name,
    description: activity.description,
    activityType: activity.activityType,
    isActive: activity.isActive,
    trackingProfile: activity.trackingProfile,
    supportedMetrics: [...activity.supportedMetrics],
    inputMode: activity.inputMode,
  };

  if (activity.category !== undefined) {
    dto.category = activity.category;
  }

  return dto;
};

class ActivityService {
  async searchActivities(
    params: ActivitySearchParams
  ): Promise<PaginatedSafeActivities> {
    const result = await activityRepository.searchActivities(params);

    return {
      activities: result.activities.map(toSafeActivityDefinition),
      total: result.total,
      page: result.page,
      limit: result.limit,
      totalPages: result.totalPages,
    };
  }
}

export const activityService = new ActivityService();
export default activityService;
