import NutritionEntry, { INutritionEntry } from "../models/NutritionEntry";
import { ClientSession, FilterQuery, UpdateQuery } from "mongoose";

class NutritionRepository {
  async create(
    data: Partial<INutritionEntry>,
    options?: { session?: ClientSession }
  ): Promise<INutritionEntry> {
    const entry = new NutritionEntry(data);
    return await entry.save(options?.session ? { session: options.session } : undefined);
  }

  async createMany(
    docs: Array<Partial<INutritionEntry>>,
    options?: { session?: ClientSession }
  ): Promise<INutritionEntry[]> {
    const insertOptions = {
      ordered: true,
      ...(options?.session ? { session: options.session } : {}),
    };
    return (await NutritionEntry.insertMany(docs, insertOptions)) as unknown as INutritionEntry[];
  }

  async findById(id: string): Promise<INutritionEntry | null> {
    return await NutritionEntry.findById(id);
  }

  async find(filter: FilterQuery<INutritionEntry>): Promise<INutritionEntry[]> {
    return await NutritionEntry.find(filter).sort({ createdAt: -1 });
  }

  async findRecentByUser(userId: string, limit: number): Promise<INutritionEntry[]> {
    return await NutritionEntry.find({ user: userId })
      .sort({ date: -1, createdAt: -1 })
      .limit(limit);
  }

  async updateOne(filter: FilterQuery<INutritionEntry>, update: UpdateQuery<INutritionEntry>): Promise<INutritionEntry | null> {
    return await NutritionEntry.findOneAndUpdate(filter, update, { new: true });
  }

  async deleteOne(filter: FilterQuery<INutritionEntry>): Promise<boolean> {
    const result = await NutritionEntry.deleteOne(filter);
    return result.deletedCount > 0;
  }
}

export const nutritionRepository = new NutritionRepository();
