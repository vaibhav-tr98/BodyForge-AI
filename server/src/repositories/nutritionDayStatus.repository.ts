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
    return await NutritionDayStatus.findOneAndUpdate(
      { user: userId, date },
      {
        $set: {
          trackingStatus,
          confirmedAt: trackingStatus === "complete" ? new Date() : null,
        },
      },
      { new: true, upsert: true, runValidators: true }
    );
  }
}

export const nutritionDayStatusRepository = new NutritionDayStatusRepository();
export default nutritionDayStatusRepository;
