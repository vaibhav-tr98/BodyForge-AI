import { del, get, set } from "idb-keyval";
import type { NutritionEntry, NutritionFood, NutritionOverview } from "../types";
import type { MealTemplate, RecentMeal } from "../types/mealTemplate.types";

const CACHE_KEY_PREFIX = "bodyforge:nutrition-cache:v1:";
const CACHE_SCHEMA_VERSION = 1;

export const MAX_CACHED_FOODS = 100;
export const MAX_CACHED_TEMPLATES = 50;
export const MAX_CACHED_RECENT_MEALS = 20;
export const MAX_CACHED_DAYS = 7;

export interface CachedNutritionDay {
  entries?: NutritionEntry[];
  overview?: NutritionOverview;
  updatedAt: number;
}

export interface UserNutritionOfflineCache {
  version: typeof CACHE_SCHEMA_VERSION;
  userId: string;
  foods: NutritionFood[];
  templates: MealTemplate[];
  recentMeals: RecentMeal[];
  days: Record<string, CachedNutritionDay>;
  updatedAt: number;
}

function getCacheKey(userId: string): string {
  return `${CACHE_KEY_PREFIX}${userId}`;
}

function createEmptyCache(userId: string): UserNutritionOfflineCache {
  return {
    version: CACHE_SCHEMA_VERSION,
    userId,
    foods: [],
    templates: [],
    recentMeals: [],
    days: {},
    updatedAt: Date.now(),
  };
}

function parseCache(raw: unknown, userId: string): UserNutritionOfflineCache {
  if (!raw || typeof raw !== "object") {
    return createEmptyCache(userId);
  }
  const obj = raw as Partial<UserNutritionOfflineCache>;
  if (obj.version !== CACHE_SCHEMA_VERSION || obj.userId !== userId) {
    return createEmptyCache(userId);
  }
  return {
    version: CACHE_SCHEMA_VERSION,
    userId,
    foods: Array.isArray(obj.foods) ? obj.foods.slice(0, MAX_CACHED_FOODS) : [],
    templates: Array.isArray(obj.templates) ? obj.templates.slice(0, MAX_CACHED_TEMPLATES) : [],
    recentMeals: Array.isArray(obj.recentMeals) ? obj.recentMeals.slice(0, MAX_CACHED_RECENT_MEALS) : [],
    days: obj.days && typeof obj.days === "object" ? obj.days : {},
    updatedAt: typeof obj.updatedAt === "number" ? obj.updatedAt : Date.now(),
  };
}

export async function loadNutritionOfflineCache(
  userId: string
): Promise<UserNutritionOfflineCache> {
  if (!userId) return createEmptyCache("");
  try {
    const raw = await get(getCacheKey(userId));
    return parseCache(raw, userId);
  } catch {
    return createEmptyCache(userId);
  }
}

const cacheWriteChains = new Map<string, Promise<void>>();

/**
 * Serializes read-modify-write operations on a user's single IndexedDB cache document
 * so concurrent writes (templates, recent meals, foods, day snapshots) never clobber each other.
 */
function withCacheWriteLock<T>(userId: string, fn: () => Promise<T>): Promise<T> {
  const prev = cacheWriteChains.get(userId) ?? Promise.resolve();
  const next = prev.then(fn, fn);
  const settled = next.then(
    () => undefined,
    () => undefined
  );
  cacheWriteChains.set(userId, settled);
  return next.finally(() => {
    if (cacheWriteChains.get(userId) === settled) {
      cacheWriteChains.delete(userId);
    }
  });
}

async function saveCache(cache: UserNutritionOfflineCache): Promise<void> {
  if (!cache.userId) return;
  try {
    await set(getCacheKey(cache.userId), {
      ...cache,
      updatedAt: Date.now(),
    });
  } catch {
    // Non-fatal: storage quota or disabled IDB must not break online logging.
  }
}

export async function cacheFoodsForUser(
  userId: string,
  incomingFoods: NutritionFood[]
): Promise<void> {
  if (!userId || incomingFoods.length === 0) return;
  await withCacheWriteLock(userId, async () => {
    const cache = await loadNutritionOfflineCache(userId);
    const byKey = new Map<string, NutritionFood>();

    // Newest entries take precedence and stay at the front for bounded LRU retention.
    for (const food of incomingFoods) {
      if (!food?.name) continue;
      const key = food._id ? `id:${food._id}` : `name:${food.name.trim().toLowerCase()}`;
      if (!byKey.has(key)) {
        byKey.set(key, food);
      }
    }
    for (const existing of cache.foods) {
      if (!existing?.name) continue;
      const key = existing._id ? `id:${existing._id}` : `name:${existing.name.trim().toLowerCase()}`;
      if (!byKey.has(key)) {
        byKey.set(key, existing);
      }
    }

    cache.foods = Array.from(byKey.values()).slice(0, MAX_CACHED_FOODS);
    await saveCache(cache);
  });
}

export async function searchCachedFoodsForUser(
  userId: string,
  query: string
): Promise<NutritionFood[]> {
  if (!userId) return [];
  const cache = await loadNutritionOfflineCache(userId);
  const q = query.trim().toLowerCase();
  if (!q) return cache.foods.slice(0, 20);

  return cache.foods
    .filter((food) => {
      const nameMatch = (food.name || "").toLowerCase().includes(q);
      const aliasMatch = Array.isArray(food.aliases)
        ? food.aliases.some((a) => (a || "").toLowerCase().includes(q))
        : false;
      return nameMatch || aliasMatch;
    })
    .slice(0, 20);
}

export async function cacheTemplatesForUser(
  userId: string,
  templates: MealTemplate[]
): Promise<void> {
  if (!userId) return;
  await withCacheWriteLock(userId, async () => {
    const cache = await loadNutritionOfflineCache(userId);
    cache.templates = templates.slice(0, MAX_CACHED_TEMPLATES);

    // Also cache available catalog food references embedded inside templates so offline search can reuse them.
    const embeddedFoods: NutritionFood[] = [];
    for (const tpl of templates) {
      for (const item of tpl.items) {
        if (item.food) {
          embeddedFoods.push({
            _id: item.food._id,
            name: item.food.name,
            aliases: item.food.aliases,
            category: item.food.category,
            baseQuantity: item.food.baseQuantity,
            baseUnit: item.food.baseUnit,
            calories: item.food.perBaseNutrition.calories,
            protein: item.food.perBaseNutrition.protein,
            carbs: item.food.perBaseNutrition.carbs,
            fat: item.food.perBaseNutrition.fat,
            servings: item.food.servings,
          });
        }
      }
    }
    if (embeddedFoods.length > 0) {
      const byKey = new Map<string, NutritionFood>();
      for (const f of [...embeddedFoods, ...cache.foods]) {
        const key = f._id ? `id:${f._id}` : `name:${f.name.trim().toLowerCase()}`;
        if (!byKey.has(key)) byKey.set(key, f);
      }
      cache.foods = Array.from(byKey.values()).slice(0, MAX_CACHED_FOODS);
    }

    await saveCache(cache);
  });
}

export async function cacheRecentMealsForUser(
  userId: string,
  recentMeals: RecentMeal[]
): Promise<void> {
  if (!userId) return;
  await withCacheWriteLock(userId, async () => {
    const cache = await loadNutritionOfflineCache(userId);
    cache.recentMeals = recentMeals.slice(0, MAX_CACHED_RECENT_MEALS);
    await saveCache(cache);
  });
}

export async function cacheDayNutritionForUser(
  userId: string,
  date: string,
  patch: { entries?: NutritionEntry[]; overview?: NutritionOverview }
): Promise<void> {
  if (!userId || !date) return;
  await withCacheWriteLock(userId, async () => {
    const cache = await loadNutritionOfflineCache(userId);
    const existing = cache.days[date] ?? { updatedAt: Date.now() };
    cache.days[date] = {
      entries: patch.entries !== undefined ? patch.entries : existing.entries,
      overview: patch.overview !== undefined ? patch.overview : existing.overview,
      updatedAt: Date.now(),
    };

    // Keep only the most recently accessed MAX_CACHED_DAYS dates (bounded storage).
    const dayKeys = Object.keys(cache.days);
    if (dayKeys.length > MAX_CACHED_DAYS) {
      dayKeys.sort((a, b) => (cache.days[b]?.updatedAt ?? 0) - (cache.days[a]?.updatedAt ?? 0));
      for (const staleKey of dayKeys.slice(MAX_CACHED_DAYS)) {
        delete cache.days[staleKey];
      }
    }

    await saveCache(cache);
  });
}

export async function clearNutritionOfflineCacheForUser(userId: string): Promise<void> {
  if (!userId) return;
  try {
    await del(getCacheKey(userId));
  } catch {
    // Ignore storage cleanup errors.
  }
}
