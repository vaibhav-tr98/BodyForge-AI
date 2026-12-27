const memoryStore = new Map<string, unknown>();

jest.mock("idb-keyval", () => ({
  get: jest.fn(async (key: string) => memoryStore.get(key)),
  set: jest.fn(async (key: string, val: unknown) => {
    memoryStore.set(key, val);
  }),
  del: jest.fn(async (key: string) => {
    memoryStore.delete(key);
  }),
}));

import {
  MAX_CACHED_DAYS,
  MAX_CACHED_FOODS,
  MAX_CACHED_TEMPLATES,
  cacheDayNutritionForUser,
  cacheFoodsForUser,
  cacheTemplatesForUser,
  clearNutritionOfflineCacheForUser,
  loadNutritionOfflineCache,
  searchCachedFoodsForUser,
} from "../nutritionOfflineCache";
import type { NutritionFood } from "../../types";
import type { MealTemplate } from "../../types/mealTemplate.types";

describe("nutritionOfflineCache", () => {
  beforeEach(() => {
    memoryStore.clear();
  });

  it("isolates cached foods, templates, and days per user", async () => {
    await cacheFoodsForUser("user-a", [
      {
        _id: "f-a",
        name: "Paneer Tikka",
        aliases: ["cottage cheese"],
        baseQuantity: 100,
        baseUnit: "g",
        calories: 265,
        protein: 18,
        carbs: 4,
        fat: 20,
      },
    ]);

    const aSearch = await searchCachedFoodsForUser("user-a", "cottage");
    const bSearch = await searchCachedFoodsForUser("user-b", "cottage");

    expect(aSearch).toHaveLength(1);
    expect(aSearch[0].name).toBe("Paneer Tikka");
    expect(bSearch).toHaveLength(0);

    await clearNutritionOfflineCacheForUser("user-a");
    expect(await searchCachedFoodsForUser("user-a", "paneer")).toHaveLength(0);
  });

  it("enforces bounded caps for foods, templates, and days and embeds template foods", async () => {
    const manyFoods: NutritionFood[] = Array.from({ length: MAX_CACHED_FOODS + 25 }, (_, i) => ({
      _id: `food-${i}`,
      name: `Food ${i}`,
      baseQuantity: 100,
      baseUnit: "g",
      calories: 100 + i,
      protein: 10,
      carbs: 10,
      fat: 2,
    }));
    await cacheFoodsForUser("user-cap", manyFoods);

    const manyTemplates: MealTemplate[] = Array.from(
      { length: MAX_CACHED_TEMPLATES + 10 },
      (_, i) => ({
        id: `tpl-${i}`,
        name: `Template ${i}`,
        category: "lunch",
        isFavorite: false,
        items:
          i === 0
            ? [
                {
                  foodId: "tpl-food-1",
                  foodName: "Embedded Oats",
                  quantity: 50,
                  unit: "g",
                  availability: "available",
                  unavailableReason: null,
                  food: {
                    _id: "tpl-food-1",
                    name: "Embedded Oats",
                    baseQuantity: 100,
                    baseUnit: "g",
                    servings: [],
                    perBaseNutrition: { calories: 389, protein: 17, carbs: 66, fat: 7 },
                  },
                  preview: { calories: 195, protein: 9, carbs: 33, fat: 4 },
                },
              ]
            : [],
        totals: { calories: 195, protein: 9, carbs: 33, fat: 4 },
        knownTotals: { calories: 195, protein: 9, carbs: 33, fat: 4 },
        unavailableCount: 0,
        createdAt: "2026-12-25T10:00:00.000Z",
        updatedAt: "2026-12-25T10:00:00.000Z",
      })
    );
    await cacheTemplatesForUser("user-cap", manyTemplates);

    for (let d = 1; d <= MAX_CACHED_DAYS + 4; d += 1) {
      await cacheDayNutritionForUser("user-cap", `2026-12-${String(d).padStart(2, "0")}`, {
        entries: [],
      });
    }

    const loaded = await loadNutritionOfflineCache("user-cap");
    expect(loaded.foods).toHaveLength(MAX_CACHED_FOODS);
    expect(loaded.foods[0].name).toBe("Embedded Oats");
    expect(loaded.templates).toHaveLength(MAX_CACHED_TEMPLATES);
    expect(Object.keys(loaded.days)).toHaveLength(MAX_CACHED_DAYS);
  });

  it("serializes concurrent cache writes without clobbering templates, foods, or day snapshots", async () => {
    await Promise.all([
      cacheFoodsForUser("user-race", [
        {
          _id: "f-1",
          name: "Chicken",
          baseQuantity: 100,
          baseUnit: "g",
          calories: 165,
          protein: 31,
          carbs: 0,
          fat: 3.6,
        },
      ]),
      cacheTemplatesForUser("user-race", [
        {
          id: "tpl-race",
          name: "Meal 1",
          category: "lunch",
          isFavorite: true,
          items: [],
          totals: { calories: 0, protein: 0, carbs: 0, fat: 0 },
          knownTotals: { calories: 0, protein: 0, carbs: 0, fat: 0 },
          unavailableCount: 0,
          createdAt: "2026-12-25T10:00:00.000Z",
          updatedAt: "2026-12-25T10:00:00.000Z",
        },
      ]),
      cacheDayNutritionForUser("user-race", "2026-12-25", { entries: [] }),
    ]);

    const loaded = await loadNutritionOfflineCache("user-race");
    expect(loaded.foods).toHaveLength(1);
    expect(loaded.templates).toHaveLength(1);
    expect(loaded.days["2026-12-25"]).toBeDefined();
  });
});
