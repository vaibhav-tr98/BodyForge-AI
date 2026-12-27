import { ClientSession } from "mongoose";
import NutritionDayStatus, {
  INutritionDayStatus,
  NutritionTrackingStatus,
} from "../models/NutritionDayStatus";

class NutritionDayStatusRepository {
  async findByUserAndDate(userId: string, date: string): Promise<INutritionDayStatus | null> {
    return await NutritionDayStatus.findOne({ user: userId, date });
  }

  async findByUserAndDateRange(
    userId: string,
    startDate: string,
    endDate: string
  ): Promise<INutritionDayStatus[]> {
    return await NutritionDayStatus.find({
      user: userId,
      date: { $gte: startDate, $lte: endDate },
    });
  }

  async upsertByUserAndDate(
    userId: string,
    date: string,
    trackingStatus: NutritionTrackingStatus
  ): Promise<INutritionDayStatus> {
    const update = {
      $set: {
        trackingStatus,
        confirmedAt: trackingStatus === "complete" ? new Date() : null,
      },
    };

    try {
      return await NutritionDayStatus.findOneAndUpdate(
        { user: userId, date },
        update,
        { new: true, upsert: true, runValidators: true }
      );
    } catch (error: unknown) {
      // Retry once if two concurrent upserts race on creating the same (user, date) document.
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        (error as { code?: unknown }).code === 11000
      ) {
        return await NutritionDayStatus.findOneAndUpdate(
          { user: userId, date },
          update,
          { new: true, upsert: true, runValidators: true }
        );
      }
      throw error;
    }
  }

  async downgradeCompleteToPartial(
    userId: string,
    date: string,
    options?: { session?: ClientSession }
  ): Promise<INutritionDayStatus | null> {
    return await NutritionDayStatus.findOneAndUpdate(
      { user: userId, date, trackingStatus: "complete" },
      {
        $set: {
          trackingStatus: "partial",
          confirmedAt: null,
        },
      },
      {
        new: true,
        runValidators: true,
        ...(options?.session ? { session: options.session } : {}),
      }
    );
  }
}

export const nutritionDayStatusRepository = new NutritionDayStatusRepository();
export default nutritionDayStatusRepository;
