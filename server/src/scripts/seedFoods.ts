import mongoose from "mongoose";
import { env } from "../config/env";
import Food from "../models/Food";
import baseFoods from "../data/nutrition-dataset.json";
import indianFoods from "../data/indian-foods.json";

export interface RawFoodRecord {
  name?: unknown;
  aliases?: unknown;
  category?: unknown;
  baseQuantity?: unknown;
  baseUnit?: unknown;
  calories?: unknown;
  protein?: unknown;
  carbs?: unknown;
  fat?: unknown;
  source?: unknown;
  servings?: unknown;
}

export interface NormalizedFoodRecord {
  name: string;
  aliases: string[];
  category: string;
  baseQuantity: number;
  baseUnit: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  source: string;
  servings?: Array<{ unit: string; quantity: number; equivalent: number }>;
}

export interface FoodSeedSummary {
  totalRawRecords: number;
  validRecords: number;
  invalidRecords: number;
  skippedDuplicates: number;
  batches: number;
  inserted: number;
  updated: number;
  failed: number;
  durationMs: number;
}

function isFiniteNonNegative(val: unknown): val is number {
  return typeof val === "number" && Number.isFinite(val) && val >= 0;
}

function normalizeFoodRecord(raw: RawFoodRecord): NormalizedFoodRecord | null {
  if (!raw || typeof raw !== "object") {
    return null;
  }

  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  const category = typeof raw.category === "string" ? raw.category.trim() : "";
  const baseUnit = typeof raw.baseUnit === "string" ? raw.baseUnit.trim() : "";
  const source = typeof raw.source === "string" ? raw.source.trim() : "";

  if (
    !name ||
    !category ||
    !baseUnit ||
    !source ||
    typeof raw.baseQuantity !== "number" ||
    !Number.isFinite(raw.baseQuantity) ||
    raw.baseQuantity <= 0 ||
    !isFiniteNonNegative(raw.calories) ||
    !isFiniteNonNegative(raw.protein) ||
    !isFiniteNonNegative(raw.carbs) ||
    !isFiniteNonNegative(raw.fat)
  ) {
    return null;
  }

  const aliases = Array.isArray(raw.aliases)
    ? raw.aliases
        .filter((a): a is string => typeof a === "string" && a.trim().length > 0)
        .map((a) => a.trim())
    : [];

  const normalized: NormalizedFoodRecord = {
    name,
    aliases,
    category,
    baseQuantity: raw.baseQuantity,
    baseUnit,
    calories: raw.calories,
    protein: raw.protein,
    carbs: raw.carbs,
    fat: raw.fat,
    source,
  };

  if (Array.isArray(raw.servings)) {
    const validServings = raw.servings
      .filter(
        (s: unknown): s is { unit: string; quantity: number; equivalent: number } =>
          Boolean(
            s &&
              typeof s === "object" &&
              typeof (s as { unit?: unknown }).unit === "string" &&
              (s as { unit: string }).unit.trim().length > 0 &&
              typeof (s as { quantity?: unknown }).quantity === "number" &&
              Number.isFinite((s as { quantity: number }).quantity) &&
              (s as { quantity: number }).quantity > 0 &&
              typeof (s as { equivalent?: unknown }).equivalent === "number" &&
              Number.isFinite((s as { equivalent: number }).equivalent) &&
              (s as { equivalent: number }).equivalent > 0
          )
      )
      .map((s) => ({
        unit: s.unit.trim(),
        quantity: s.quantity,
        equivalent: s.equivalent,
      }));
    if (validServings.length > 0) {
      normalized.servings = validServings;
    }
  }

  return normalized;
}

export function prepareFoodSeedRecords(
  primaryRecords: RawFoodRecord[] = baseFoods as RawFoodRecord[],
  secondaryRecords: RawFoodRecord[] = indianFoods as RawFoodRecord[]
): {
  records: NormalizedFoodRecord[];
  totalRawRecords: number;
  invalidRecords: number;
  skippedDuplicates: number;
} {
  const deduped = new Map<string, NormalizedFoodRecord>();
  const combined = [...primaryRecords, ...secondaryRecords];
  let invalidRecords = 0;
  let skippedDuplicates = 0;

  for (const raw of combined) {
    const normalized = normalizeFoodRecord(raw);
    if (!normalized) {
      invalidRecords++;
      continue;
    }

    if (deduped.has(normalized.name)) {
      skippedDuplicates++;
      continue;
    }
    deduped.set(normalized.name, normalized);
  }

  return {
    records: Array.from(deduped.values()),
    totalRawRecords: combined.length,
    invalidRecords,
    skippedDuplicates,
  };
}

export async function runFoodSeed(): Promise<FoodSeedSummary> {
  const startedAt = Date.now();
  console.log("Starting batched Food DB seeding...");

  const { records, totalRawRecords, invalidRecords, skippedDuplicates } =
    prepareFoodSeedRecords();

  if (records.length === 0) {
    throw new Error("Food dataset validation produced 0 valid records; aborting seed.");
  }

  let inserted = 0;
  let updated = 0;
  let failed = 0;

  const BATCH_SIZE = 1000;
  const totalBatches = Math.ceil(records.length / BATCH_SIZE);

  console.log(
    `Processing ${records.length} valid foods (raw: ${totalRawRecords}, invalid skipped: ${invalidRecords}, duplicates merged: ${skippedDuplicates}) in ${totalBatches} batches...`
  );

  for (let i = 0; i < records.length; i += BATCH_SIZE) {
    const batch = records.slice(i, i + BATCH_SIZE);

    const operations = batch.map((food) => ({
      updateOne: {
        filter: { name: food.name },
        update: { $set: food },
        upsert: true,
      },
    }));

    try {
      const result = await Food.bulkWrite(operations, { ordered: false });
      inserted += result.upsertedCount || 0;
      updated += result.matchedCount || 0;
    } catch (error: any) {
      console.error(
        `Error processing food batch ${Math.floor(i / BATCH_SIZE) + 1}:`,
        error?.message || String(error)
      );

      if (error?.result) {
        const batchUpserted = error.result.nUpserted || 0;
        const batchMatched = error.result.nMatched || 0;
        inserted += batchUpserted;
        updated += batchMatched;
        failed += Math.max(0, batch.length - (batchUpserted + batchMatched));
      } else {
        failed += batch.length;
      }
    }
  }

  const summary: FoodSeedSummary = {
    totalRawRecords,
    validRecords: records.length,
    invalidRecords,
    skippedDuplicates,
    batches: totalBatches,
    inserted,
    updated,
    failed,
    durationMs: Date.now() - startedAt,
  };

  console.log("Food Seeding summary:", summary);

  if (failed > 0) {
    throw new Error(`Food seeding completed with ${failed} failed records.`);
  }

  return summary;
}

async function seedFoods(): Promise<void> {
  let exitCode = 0;
  try {
    console.log("Connecting to MongoDB for standalone food seeding...");
    await mongoose.connect(env.mongoUri);
    console.log("Connected to MongoDB.");

    await runFoodSeed();
  } catch (error) {
    exitCode = 1;
    console.error("Food seeding failed:", error);
  } finally {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
      console.log("Disconnected from MongoDB.");
    }
    process.exit(exitCode);
  }
}

if (require.main === module) {
  seedFoods();
}
