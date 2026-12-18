import ActivityDefinition, { IActivityDefinition } from "../models/ActivityDefinition";
import { CatalogActivityType, TrackingProfile } from "../data/activityCatalog";
import { escapeRegex } from "../utils/regex";

export interface ActivitySearchParams {
  q?: string;
  activityType?: CatalogActivityType;
  trackingProfile?: TrackingProfile;
  page: number;
  limit: number;
}

export interface PaginatedActivities {
  activities: IActivityDefinition[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

class ActivityRepository {
  async searchActivities(params: ActivitySearchParams): Promise<PaginatedActivities> {
    const { q, activityType, trackingProfile, page, limit } = params;

    const query: Record<string, unknown> = {
      isActive: true,
    };

    if (activityType) {
      query.activityType = activityType;
    }

    if (trackingProfile) {
      query.trackingProfile = trackingProfile;
    }

    if (q && q.trim() !== "") {
      const searchRegex = new RegExp(escapeRegex(q.trim()), "i");
      query.$or = [
        { name: searchRegex },
        { slug: searchRegex },
        { category: searchRegex },
        { description: searchRegex },
      ];
    }

    const skip = (page - 1) * limit;

    const [activities, total] = await Promise.all([
      ActivityDefinition.find(query)
        .sort({ name: 1, slug: 1 })
        .skip(skip)
        .limit(limit)
        .exec(),
      ActivityDefinition.countDocuments(query),
    ]);

    return {
      activities,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  async findBySlug(slug: string): Promise<IActivityDefinition | null> {
    return await ActivityDefinition.findOne({
      slug: slug.trim().toLowerCase(),
    }).exec();
  }

  async findById(id: string): Promise<IActivityDefinition | null> {
    return await ActivityDefinition.findById(id).exec();
  }
}

export const activityRepository = new ActivityRepository();
export default activityRepository;
