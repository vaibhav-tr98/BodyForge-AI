import crypto from "crypto";
import mongoose from "mongoose";
import { AppError } from "../errors/AppError";
import { IFood } from "../models/Food";
import { IMealTemplate, IMealTemplateItem, MealCategory } from "../models/MealTemplate";
import { INutritionEntry } from "../models/NutritionEntry";
import IdempotencyRecord from "../models/IdempotencyRecord";
import { mealTemplateRepository } from "../repositories/mealTemplate.repository";
import { nutritionRepository } from "../repositories/nutrition.repository";
import { nutritionDayStatusRepository } from "../repositories/nutritionDayStatus.repository";
import { foodService } from "./food.service";
import { hashContext } from "../utils/hashContext";

export interface MacroValuesDTO {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
}

export interface FoodReferenceDTO {
  _id: string;
  name: string;
  aliases: string[];
  category: string;
  baseQuantity: number;
  baseUnit: string;
  servings: Array<{ unit: string; quantity: number; equivalent: number }>;
  perBaseNutrition: MacroValuesDTO;
}

export type MealItemAvailability =
  | "available"
  | "unavailable_food"
  | "incompatible_unit";

export interface ResolvedMealItemDTO {
  foodId: string | null;
  foodName: string;
  quantity: number;
  unit: string;
  availability: MealItemAvailability;
  unavailableReason: string | null;
  food: FoodReferenceDTO | null;
  preview: MacroValuesDTO | null;
}

export interface MealTemplateDTO {
  id: string;
  name: string;
  category: MealCategory;
  isFavorite: boolean;
  items: ResolvedMealItemDTO[];
  totals: MacroValuesDTO | null;
  knownTotals: MacroValuesDTO;
  unavailableCount: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface RecentMealDTO {
  id: string;
  date: string;
  mealGroupId: string | null;
  mealCategory: MealCategory | null;
  label: string;
  items: Array<
    ResolvedMealItemDTO & {
      loggedMacros: MacroValuesDTO;
    }
  >;
  loggedTotals: MacroValuesDTO;
  unavailableCount: number;
  lastLoggedAt: Date;
}

export interface MealItemInput {
  foodId?: string;
  foodName?: string;
  quantity: number;
  unit: string;
}

export interface QuickLogResponseDTO {
  mealGroupId: string;
  date: string;
  mealCategory: MealCategory | null;
  entries: INutritionEntry[];
  totals: MacroValuesDTO;
}

const IDEMPOTENCY_LEASE_MS = 30_000;
const IDEMPOTENCY_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_IDEMPOTENCY_ACQUIRE_ATTEMPTS = 3;

interface QuickLogIdempotencyLease {
  recordId: mongoose.Types.ObjectId;
  idempotencyKey: string;
  ownerToken: string;
}

type QuickLogLeaseAcquireResult =
  | { replayed: true; body: QuickLogResponseDTO }
  | { replayed: false; lease: QuickLogIdempotencyLease };

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === 11000
  );
}

function isUnknownTransactionCommitResult(error: unknown): boolean {
  if (typeof error !== "object" || error === null) {
    return false;
  }
  const candidate = error as {
    errorLabels?: unknown;
    hasErrorLabel?: (label: string) => boolean;
  };
  if (typeof candidate.hasErrorLabel === "function") {
    try {
      if (candidate.hasErrorLabel("UnknownTransactionCommitResult")) {
        return true;
      }
    } catch {
      // Fall through to errorLabels array check.
    }
  }
  return (
    Array.isArray(candidate.errorLabels) &&
    candidate.errorLabels.includes("UnknownTransactionCommitResult")
  );
}

function serializeQuickLogResponse(responseData: QuickLogResponseDTO): QuickLogResponseDTO {
  return JSON.parse(JSON.stringify(responseData)) as QuickLogResponseDTO;
}

async function acquireQuickLogIdempotencyLease(
  userId: string,
  clientRequestId: string,
  requestHash: string
): Promise<QuickLogLeaseAcquireResult> {
  const idempotencyKey = `meal-log:${clientRequestId}`;

  for (let attempt = 0; attempt < MAX_IDEMPOTENCY_ACQUIRE_ATTEMPTS; attempt += 1) {
    const now = new Date();
    const ownerToken = crypto.randomBytes(32).toString("hex");
    const lockedUntil = new Date(now.getTime() + IDEMPOTENCY_LEASE_MS);
    const expiresAt = new Date(now.getTime() + IDEMPOTENCY_RETENTION_MS);

    try {
      const created = await IdempotencyRecord.create({
        user: userId,
        key: idempotencyKey,
        requestHash,
        ownerToken,
        status: "in_progress",
        lockedUntil,
        expiresAt,
      });
      return {
        replayed: false,
        lease: {
          recordId: created._id as mongoose.Types.ObjectId,
          idempotencyKey,
          ownerToken,
        },
      };
    } catch (err: unknown) {
      if (!isDuplicateKeyError(err)) {
        throw err;
      }

      const existing = await IdempotencyRecord.findOne({
        user: userId,
        key: idempotencyKey,
      });
      if (!existing) {
        // Record was deleted between duplicate-key error and lookup; retry acquisition cleanly.
        continue;
      }

      // Always verify request hash BEFORE considering replay or expired-lock reclamation.
      if (existing.requestHash !== requestHash) {
        throw new AppError(
          "Idempotency key reused for a different meal request",
          409,
          true,
          "IDEMPOTENCY_KEY_REUSE"
        );
      }

      if (existing.status === "completed") {
        if (existing.response?.body?.data) {
          return {
            replayed: true,
            body: existing.response.body.data as QuickLogResponseDTO,
          };
        }
        throw new AppError(
          "Stored idempotent meal response is missing",
          500,
          true,
          "IDEMPOTENCY_RESPONSE_MISSING"
        );
      }

      const isExpired = !existing.lockedUntil || existing.lockedUntil <= now;
      if (!isExpired) {
        throw new AppError(
          "Meal quick-log request is already in progress",
          409,
          true,
          "IDEMPOTENCY_REQUEST_IN_PROGRESS"
        );
      }

      // Atomic compare-and-set reclaim assigning a fresh ownership token.
      const reclaimed = await IdempotencyRecord.findOneAndUpdate(
        {
          _id: existing._id,
          user: userId,
          key: idempotencyKey,
          status: "in_progress",
          requestHash,
          lockedUntil: existing.lockedUntil ?? null,
          ownerToken: existing.ownerToken ?? null,
        },
        {
          $set: {
            lockedUntil,
            ownerToken,
            expiresAt,
          },
        },
        { new: true }
      );

      if (reclaimed) {
        return {
          replayed: false,
          lease: {
            recordId: reclaimed._id as mongoose.Types.ObjectId,
            idempotencyKey,
            ownerToken,
          },
        };
      }

      // Re-check if the prior owner completed the request during our reclaim race.
      const afterCas = await IdempotencyRecord.findOne({
        user: userId,
        key: idempotencyKey,
      });
      if (afterCas) {
        if (afterCas.requestHash !== requestHash) {
          throw new AppError(
            "Idempotency key reused for a different meal request",
            409,
            true,
            "IDEMPOTENCY_KEY_REUSE"
          );
        }
        if (afterCas.status === "completed" && afterCas.response?.body?.data) {
          return {
            replayed: true,
            body: afterCas.response.body.data as QuickLogResponseDTO,
          };
        }
      }

      throw new AppError(
        "Meal quick-log request is already in progress",
        409,
        true,
        "IDEMPOTENCY_REQUEST_IN_PROGRESS"
      );
    }
  }

  throw new AppError("Idempotency conflict while logging meal", 409, true, "IDEMPOTENCY_CONFLICT");
}

async function completeQuickLogIdempotencyLease(params: {
  userId: string;
  lease: QuickLogIdempotencyLease;
  responseData: QuickLogResponseDTO;
  session: mongoose.ClientSession;
}): Promise<void> {
  const result = await IdempotencyRecord.updateOne(
    {
      _id: params.lease.recordId,
      user: params.userId,
      key: params.lease.idempotencyKey,
      status: "in_progress",
      ownerToken: params.lease.ownerToken,
    },
    {
      $set: {
        status: "completed",
        lockedUntil: null,
        response: {
          statusCode: 201,
          body: {
            success: true,
            data: serializeQuickLogResponse(params.responseData),
          },
        },
      },
    },
    { session: params.session }
  );

  if (result.matchedCount !== 1) {
    throw new AppError(
      "Idempotency ownership lost before meal quick-log could commit",
      409,
      true,
      "IDEMPOTENCY_LEASE_LOST"
    );
  }
}

async function releaseQuickLogIdempotencyLease(
  userId: string,
  lease: QuickLogIdempotencyLease
): Promise<void> {
  await IdempotencyRecord.deleteOne({
    _id: lease.recordId,
    user: userId,
    key: lease.idempotencyKey,
    status: "in_progress",
    ownerToken: lease.ownerToken,
  }).catch(() => undefined);
}

const ZERO_MACROS = (): MacroValuesDTO => ({
  calories: 0,
  protein: 0,
  carbs: 0,
  fat: 0,
});

function addMacros(target: MacroValuesDTO, add: MacroValuesDTO): MacroValuesDTO {
  return {
    calories: target.calories + add.calories,
    protein: target.protein + add.protein,
    carbs: target.carbs + add.carbs,
    fat: target.fat + add.fat,
  };
}

function toFoodReferenceDTO(food: IFood): FoodReferenceDTO {
  return {
    _id: (food._id as mongoose.Types.ObjectId).toString(),
    name: food.name,
    aliases: Array.isArray(food.aliases) ? food.aliases : [],
    category: food.category || "",
    baseQuantity: food.baseQuantity,
    baseUnit: food.baseUnit,
    servings: Array.isArray(food.servings)
      ? food.servings.map((s) => ({
          unit: s.unit,
          quantity: s.quantity,
          equivalent: s.equivalent,
        }))
      : [],
    perBaseNutrition: {
      calories: food.calories,
      protein: food.protein,
      carbs: food.carbs,
      fat: food.fat,
    },
  };
}

function buildFoodLookupMaps(foods: IFood[]): {
  byId: Map<string, IFood>;
  byExactName: Map<string, IFood>;
} {
  const byId = new Map<string, IFood>();
  const byExactName = new Map<string, IFood>();

  for (const food of foods) {
    const id = food._id ? String(food._id) : "";
    if (id) byId.set(id, food);

    const normalizedName = (food.name || "").trim().toLowerCase();
    if (normalizedName && !byExactName.has(normalizedName)) {
      byExactName.set(normalizedName, food);
    }

    if (Array.isArray(food.aliases)) {
      for (const alias of food.aliases) {
        const normalizedAlias = (alias || "").trim().toLowerCase();
        if (normalizedAlias && !byExactName.has(normalizedAlias)) {
          byExactName.set(normalizedAlias, food);
        }
      }
    }
  }

  return { byId, byExactName };
}

function resolveItemPreview(
  food: IFood | undefined,
  fallbackName: string,
  fallbackFoodId: string | null,
  quantity: number,
  unit: string
): ResolvedMealItemDTO {
  if (!food) {
    return {
      foodId: fallbackFoodId,
      foodName: fallbackName,
      quantity,
      unit,
      availability: "unavailable_food",
      unavailableReason: "Food is no longer available in the catalog.",
      food: null,
      preview: null,
    };
  }

  try {
    const preview = foodService.calculateMacrosForFood(food, quantity, unit);
    return {
      foodId: String(food._id),
      foodName: food.name,
      quantity,
      unit,
      availability: "available",
      unavailableReason: null,
      food: toFoodReferenceDTO(food),
      preview,
    };
  } catch (err) {
    return {
      foodId: String(food._id),
      foodName: food.name,
      quantity,
      unit,
      availability: "incompatible_unit",
      unavailableReason:
        err instanceof AppError ? err.message : `Unit "${unit}" is incompatible with "${food.name}".`,
      food: toFoodReferenceDTO(food),
      preview: null,
    };
  }
}

function buildTemplateDTO(
  template: IMealTemplate,
  foodMapById: Map<string, IFood>
): MealTemplateDTO {
  let knownTotals = ZERO_MACROS();
  let unavailableCount = 0;

  const items = template.items.map((item) => {
    const foodIdStr = item.foodId ? String(item.foodId) : null;
    const food = foodIdStr ? foodMapById.get(foodIdStr) : undefined;
    const resolved = resolveItemPreview(
      food,
      item.foodNameSnapshot,
      foodIdStr,
      item.quantity,
      item.unit
    );
    if (resolved.preview) {
      knownTotals = addMacros(knownTotals, resolved.preview);
    } else {
      unavailableCount += 1;
    }
    return resolved;
  });

  return {
    id: String(template._id),
    name: template.name,
    category: template.category,
    isFavorite: Boolean(template.isFavorite),
    items,
    totals: unavailableCount === 0 ? knownTotals : null,
    knownTotals,
    unavailableCount,
    createdAt: template.createdAt,
    updatedAt: template.updatedAt,
  };
}

class MealTemplateService {
  private async resolveStrictFoodItems(items: MealItemInput[]): Promise<
    Array<{
      food: IFood;
      quantity: number;
      unit: string;
      macros: MacroValuesDTO;
    }>
  > {
    const requestedIds = items
      .map((item) => item.foodId)
      .filter((id): id is string => typeof id === "string" && id.length > 0);
    const requestedNamesWithoutId = items
      .filter((item) => !item.foodId && item.foodName)
      .map((item) => item.foodName!.trim());

    const [foodsById, foodsByName] = await Promise.all([
      requestedIds.length > 0 ? foodService.getFoodsByIds(requestedIds) : Promise.resolve([]),
      requestedNamesWithoutId.length > 0
        ? foodService.getFoodsExactByNames(requestedNamesWithoutId)
        : Promise.resolve([]),
    ]);

    const { byId, byExactName } = buildFoodLookupMaps([...foodsById, ...foodsByName]);
    const resolved: Array<{
      food: IFood;
      quantity: number;
      unit: string;
      macros: MacroValuesDTO;
    }> = [];

    for (const item of items) {
      const unit = item.unit.trim();
      const food = item.foodId
        ? byId.get(item.foodId)
        : item.foodName
          ? byExactName.get(item.foodName.trim().toLowerCase())
          : undefined;

      if (!food) {
        const label = item.foodName || item.foodId || "item";
        throw new AppError(
          `Food "${label}" is unavailable in the food catalog and cannot be saved or logged.`,
          404,
          true,
          "FOOD_NOT_AVAILABLE"
        );
      }

      const macros = foodService.calculateMacrosForFood(food, item.quantity, unit);
      resolved.push({
        food,
        quantity: item.quantity,
        unit,
        macros,
      });
    }

    return resolved;
  }

  private toTemplateItems(
    resolved: Array<{ food: IFood; quantity: number; unit: string }>
  ): IMealTemplateItem[] {
    return resolved.map((entry) => ({
      foodId: new mongoose.Types.ObjectId(String(entry.food._id)),
      foodNameSnapshot: entry.food.name,
      quantity: entry.quantity,
      unit: entry.unit,
    }));
  }

  async listTemplates(
    userId: string,
    params: {
      favoritesOnly?: boolean;
      category?: MealCategory;
      page: number;
      limit: number;
    }
  ): Promise<{
    templates: MealTemplateDTO[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  }> {
    const { templates, total } = await mealTemplateRepository.findByUser({
      userId,
      favoritesOnly: params.favoritesOnly,
      category: params.category,
      page: params.page,
      limit: params.limit,
    });

    const foodIds = templates.flatMap((t) =>
      t.items.map((item) => (item.foodId ? String(item.foodId) : ""))
    );
    const foods = await foodService.getFoodsByIds(foodIds);
    const { byId } = buildFoodLookupMaps(foods);

    return {
      templates: templates.map((t) => buildTemplateDTO(t, byId)),
      total,
      page: params.page,
      limit: params.limit,
      totalPages: Math.max(1, Math.ceil(total / params.limit)),
    };
  }

  async getTemplateById(userId: string, templateId: string): Promise<MealTemplateDTO> {
    const template = await mealTemplateRepository.findByIdAndUser(templateId, userId);
    if (!template) {
      throw new AppError("Meal template not found", 404);
    }

    const foods = await foodService.getFoodsByIds(
      template.items.map((item) => String(item.foodId))
    );
    const { byId } = buildFoodLookupMaps(foods);
    return buildTemplateDTO(template, byId);
  }

  async createTemplate(
    userId: string,
    data: {
      name: string;
      category: MealCategory;
      isFavorite: boolean;
      items: MealItemInput[];
    }
  ): Promise<MealTemplateDTO> {
    const resolved = await this.resolveStrictFoodItems(data.items);
    const created = await mealTemplateRepository.create(userId, {
      name: data.name.trim(),
      category: data.category,
      isFavorite: data.isFavorite,
      items: this.toTemplateItems(resolved),
    });

    const { byId } = buildFoodLookupMaps(resolved.map((r) => r.food));
    return buildTemplateDTO(created, byId);
  }

  async updateTemplate(
    userId: string,
    templateId: string,
    data: {
      name?: string;
      category?: MealCategory;
      isFavorite?: boolean;
      items?: MealItemInput[];
    }
  ): Promise<MealTemplateDTO> {
    const existing = await mealTemplateRepository.findByIdAndUser(templateId, userId);
    if (!existing) {
      throw new AppError("Meal template not found", 404);
    }

    const updateFields: Partial<
      Pick<IMealTemplate, "name" | "category" | "isFavorite" | "items">
    > = {};

    if (data.name !== undefined) updateFields.name = data.name.trim();
    if (data.category !== undefined) updateFields.category = data.category;
    if (data.isFavorite !== undefined) updateFields.isFavorite = data.isFavorite;

    let resolvedFoods: IFood[] = [];
    if (data.items !== undefined) {
      const resolved = await this.resolveStrictFoodItems(data.items);
      updateFields.items = this.toTemplateItems(resolved);
      resolvedFoods = resolved.map((r) => r.food);
    } else {
      resolvedFoods = await foodService.getFoodsByIds(
        existing.items.map((item) => String(item.foodId))
      );
    }

    const updated = await mealTemplateRepository.updateByIdAndUser(
      templateId,
      userId,
      updateFields
    );
    if (!updated) {
      throw new AppError("Meal template not found", 404);
    }

    const { byId } = buildFoodLookupMaps(resolvedFoods);
    return buildTemplateDTO(updated, byId);
  }

  async setFavorite(
    userId: string,
    templateId: string,
    isFavorite: boolean
  ): Promise<MealTemplateDTO> {
    const updated = await mealTemplateRepository.updateFavoriteByIdAndUser(
      templateId,
      userId,
      isFavorite
    );
    if (!updated) {
      throw new AppError("Meal template not found", 404);
    }

    const foods = await foodService.getFoodsByIds(
      updated.items.map((item) => String(item.foodId))
    );
    const { byId } = buildFoodLookupMaps(foods);
    return buildTemplateDTO(updated, byId);
  }

  async deleteTemplate(userId: string, templateId: string): Promise<void> {
    const deleted = await mealTemplateRepository.deleteByIdAndUser(templateId, userId);
    if (!deleted) {
      throw new AppError("Meal template not found", 404);
    }
  }

  async getRecentMeals(userId: string, limit: number = 10): Promise<RecentMealDTO[]> {
    const safeLimit = Math.min(30, Math.max(1, Math.trunc(limit)));
    const scanCap = Math.min(300, safeLimit * 12);
    const recentEntries = await nutritionRepository.findRecentByUser(userId, scanCap);
    if (recentEntries.length === 0) {
      return [];
    }

    // Group entries sharing (date, mealGroupId); keep legacy entries without mealGroupId distinct.
    const groups = new Map<string, INutritionEntry[]>();
    for (const entry of recentEntries) {
      const groupKey = entry.mealGroupId
        ? `${entry.date}::group::${entry.mealGroupId}`
        : `${entry.date}::entry::${String(entry._id)}`;
      const existing = groups.get(groupKey);
      if (existing) {
        existing.push(entry);
      } else {
        groups.set(groupKey, [entry]);
      }
    }

    // Deduplicate reusable combinations by sorted normalized signature, preserving most recent occurrence.
    const seenSignatures = new Set<string>();
    const selectedGroups: Array<{
      groupKey: string;
      entries: INutritionEntry[];
      lastLoggedAt: Date;
    }> = [];

    for (const [groupKey, groupEntries] of groups.entries()) {
      const signature = groupEntries
        .map((e) => {
          const key = e.foodId
            ? `id:${String(e.foodId)}`
            : `name:${(e.foodName || "").trim().toLowerCase()}`;
          return `${key}|${e.quantity}|${(e.unit || "").trim().toLowerCase()}`;
        })
        .sort()
        .join(";");

      if (seenSignatures.has(signature)) continue;
      seenSignatures.add(signature);

      const lastLoggedAt = groupEntries.reduce(
        (latest, entry) => (entry.createdAt > latest ? entry.createdAt : latest),
        groupEntries[0].createdAt
      );
      selectedGroups.push({ groupKey, entries: groupEntries, lastLoggedAt });

      if (selectedGroups.length >= safeLimit) {
        break;
      }
    }

    const foodIdsToCheck = selectedGroups.flatMap((g) =>
      g.entries
        .map((e) => (e.foodId ? String(e.foodId) : ""))
        .filter(Boolean)
    );
    const legacyNamesToCheck = selectedGroups.flatMap((g) =>
      g.entries
        .filter((e) => !e.foodId)
        .map((e) => e.foodName)
    );

    const [foodsById, foodsByName] = await Promise.all([
      foodIdsToCheck.length > 0 ? foodService.getFoodsByIds(foodIdsToCheck) : Promise.resolve([]),
      legacyNamesToCheck.length > 0
        ? foodService.getFoodsExactByNames(legacyNamesToCheck)
        : Promise.resolve([]),
    ]);
    const { byId, byExactName } = buildFoodLookupMaps([...foodsById, ...foodsByName]);

    return selectedGroups.map(({ groupKey, entries, lastLoggedAt }) => {
      let loggedTotals = ZERO_MACROS();
      let unavailableCount = 0;

      const sortedEntries = [...entries].sort((a, b) =>
        (a.foodName || "").localeCompare(b.foodName || "")
      );

      const items = sortedEntries.map((entry) => {
        const loggedMacros: MacroValuesDTO = {
          calories: entry.calories,
          protein: entry.protein,
          carbs: entry.carbs,
          fat: entry.fat,
        };
        loggedTotals = addMacros(loggedTotals, loggedMacros);

        const foodIdStr = entry.foodId ? String(entry.foodId) : null;
        const matchedFood = foodIdStr
          ? byId.get(foodIdStr)
          : byExactName.get((entry.foodName || "").trim().toLowerCase());
        const resolved = resolveItemPreview(
          matchedFood,
          entry.foodName,
          foodIdStr,
          entry.quantity,
          entry.unit
        );
        if (resolved.availability !== "available") {
          unavailableCount += 1;
        }
        return {
          ...resolved,
          loggedMacros,
        };
      });

      const first = sortedEntries[0];
      const label =
        items.length === 1
          ? items[0].foodName
          : `${items[0].foodName} + ${items.length - 1} more`;

      return {
        id: groupKey,
        date: first.date,
        mealGroupId: first.mealGroupId ?? null,
        mealCategory: first.mealCategory ?? null,
        label,
        items,
        loggedTotals,
        unavailableCount,
        lastLoggedAt,
      };
    });
  }

  async quickLogMeal(
    userId: string,
    input: {
      date: string;
      mealCategory?: MealCategory;
      clientRequestId?: string;
      items: MealItemInput[];
    }
  ): Promise<{ body: QuickLogResponseDTO; replayed: boolean }> {
    const trimmedRequestId = input.clientRequestId?.trim() || "";
    const requestHash = trimmedRequestId
      ? hashContext({
          date: input.date,
          mealCategory: input.mealCategory ?? null,
          items: input.items,
        })
      : null;

    let lease: QuickLogIdempotencyLease | null = null;
    if (trimmedRequestId && requestHash) {
      const acquireResult = await acquireQuickLogIdempotencyLease(
        userId,
        trimmedRequestId,
        requestHash
      );
      if (acquireResult.replayed) {
        return {
          body: acquireResult.body,
          replayed: true,
        };
      }
      lease = acquireResult.lease;
    }

    let uncertainCommitOutcome = false;
    try {
      // Keep catalog resolution and macro calculation outside the transaction to minimize duration.
      const resolved = await this.resolveStrictFoodItems(input.items);

      // Generate stable mealGroupId and document _ids before the transaction callback so retries
      // reuse identical operation identities.
      const mealGroupId = crypto.randomUUID();
      let totals = ZERO_MACROS();

      const docsToInsert = resolved.map((entry) => {
        totals = addMacros(totals, entry.macros);
        return {
          _id: new mongoose.Types.ObjectId(),
          user: new mongoose.Types.ObjectId(userId),
          date: input.date,
          foodId: new mongoose.Types.ObjectId(String(entry.food._id)),
          mealGroupId,
          ...(input.mealCategory ? { mealCategory: input.mealCategory } : {}),
          foodName: entry.food.name,
          quantity: entry.quantity,
          unit: entry.unit,
          calories: entry.macros.calories,
          protein: entry.macros.protein,
          carbs: entry.macros.carbs,
          fat: entry.macros.fat,
        };
      });

      const session = await mongoose.startSession();
      let responseData: QuickLogResponseDTO | null = null;
      try {
        await session.withTransaction(async () => {
          const entries = await nutritionRepository.createMany(docsToInsert, { session });
          await nutritionDayStatusRepository.downgradeCompleteToPartial(
            userId,
            input.date,
            { session }
          );

          const candidateResponse: QuickLogResponseDTO = {
            mealGroupId,
            date: input.date,
            mealCategory: input.mealCategory ?? null,
            entries,
            totals,
          };

          if (lease) {
            await completeQuickLogIdempotencyLease({
              userId,
              lease,
              responseData: candidateResponse,
              session,
            });
          }

          responseData = candidateResponse;
        });
      } catch (txError) {
        if (isUnknownTransactionCommitResult(txError)) {
          uncertainCommitOutcome = true;
        }
        throw txError;
      } finally {
        await session.endSession();
      }

      if (!responseData) {
        throw new AppError("Failed to persist meal quick-log transaction", 500);
      }

      return { body: responseData, replayed: false };
    } catch (error) {
      if (lease && !uncertainCommitOutcome) {
        await releaseQuickLogIdempotencyLease(userId, lease);
      }
      throw error;
    }
  }
}

export const mealTemplateService = new MealTemplateService();
export default mealTemplateService;
