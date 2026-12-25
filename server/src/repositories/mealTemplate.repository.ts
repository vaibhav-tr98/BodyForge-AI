import mongoose from "mongoose";
import MealTemplate, { IMealTemplate, MealCategory } from "../models/MealTemplate";

export interface MealTemplateListFilter {
  userId: string;
  favoritesOnly?: boolean;
  category?: MealCategory;
  page: number;
  limit: number;
}

class MealTemplateRepository {
  async findByUser(
    filter: MealTemplateListFilter
  ): Promise<{ templates: IMealTemplate[]; total: number }> {
    const query: Record<string, unknown> = {
      user: new mongoose.Types.ObjectId(filter.userId),
    };
    if (filter.favoritesOnly) {
      query.isFavorite = true;
    }
    if (filter.category) {
      query.category = filter.category;
    }

    const skip = (filter.page - 1) * filter.limit;
    const [templates, total] = await Promise.all([
      MealTemplate.find(query)
        .sort({ isFavorite: -1, updatedAt: -1 })
        .skip(skip)
        .limit(filter.limit)
        .lean() as unknown as Promise<IMealTemplate[]>,
      MealTemplate.countDocuments(query),
    ]);

    return { templates, total };
  }

  async findByIdAndUser(id: string, userId: string): Promise<IMealTemplate | null> {
    if (!mongoose.isObjectIdOrHexString(id)) return null;
    return (await MealTemplate.findOne({
      _id: id,
      user: userId,
    }).lean()) as unknown as IMealTemplate | null;
  }

  async create(
    userId: string,
    data: Pick<IMealTemplate, "name" | "category" | "isFavorite" | "items">
  ): Promise<IMealTemplate> {
    const doc = new MealTemplate({
      user: new mongoose.Types.ObjectId(userId),
      name: data.name,
      category: data.category,
      isFavorite: data.isFavorite,
      items: data.items,
    });
    const saved = await doc.save();
    return saved.toObject() as unknown as IMealTemplate;
  }

  async updateByIdAndUser(
    id: string,
    userId: string,
    update: Partial<Pick<IMealTemplate, "name" | "category" | "isFavorite" | "items">>
  ): Promise<IMealTemplate | null> {
    if (!mongoose.isObjectIdOrHexString(id)) return null;
    return (await MealTemplate.findOneAndUpdate(
      { _id: id, user: userId },
      { $set: update },
      { new: true, runValidators: true }
    ).lean()) as unknown as IMealTemplate | null;
  }

  async updateFavoriteByIdAndUser(
    id: string,
    userId: string,
    isFavorite: boolean
  ): Promise<IMealTemplate | null> {
    if (!mongoose.isObjectIdOrHexString(id)) return null;
    return (await MealTemplate.findOneAndUpdate(
      { _id: id, user: userId },
      { $set: { isFavorite } },
      { new: true, runValidators: true }
    ).lean()) as unknown as IMealTemplate | null;
  }

  async deleteByIdAndUser(id: string, userId: string): Promise<boolean> {
    if (!mongoose.isObjectIdOrHexString(id)) return false;
    const result = await MealTemplate.deleteOne({ _id: id, user: userId });
    return result.deletedCount > 0;
  }
}

export const mealTemplateRepository = new MealTemplateRepository();
export default mealTemplateRepository;
