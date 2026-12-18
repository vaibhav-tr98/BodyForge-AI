import mongoose from "mongoose";
import Exercise from "../models/Exercise";
import { env } from "../config/env";
import logger from "../utils/logger";
import {
  ActivityType,
  BodyPartGroup,
  DEFAULT_ACTIVITY_TYPE,
  TargetMuscleGroup,
  deriveExerciseTaxonomy,
  normalizeActivityType,
} from "../utils/exerciseTaxonomy";

const DATASET_URL =
  "https://raw.githubusercontent.com/yuhonas/free-exercise-db/main/dist/exercises.json";
const FETCH_TIMEOUT_MS = 30_000;
const BATCH_SIZE = 500;

export interface ExternalExercise {
  id?: string;
  name?: unknown;
  force?: string | null;
  level?: unknown;
  mechanic?: string | null;
  equipment?: unknown;
  primaryMuscles?: unknown;
  secondaryMuscles?: unknown;
  instructions?: unknown;
  category?: unknown;
  activityType?: unknown;
  images?: unknown;
}

export interface NormalizedExerciseRecord {
  name: string;
  category?: string;
  equipment?: string;
  primaryMuscles: string[];
  secondaryMuscles: string[];
  activityType: ActivityType;
  bodyParts: BodyPartGroup[];
  targetMuscles: TargetMuscleGroup[];
  difficulty: "beginner" | "intermediate" | "advanced";
  instructions: string[];
}

export interface ExerciseSeedSummary {
  totalRawRecords: number;
  validRecords: number;
  invalidRecords: number;
  skippedDuplicates: number;
  batches: number;
  inserted: number;
  updated: number;
  unchanged: number;
  failed: number;
  durationMs: number;
}

export const mapDifficulty = (
  level: unknown
): "beginner" | "intermediate" | "advanced" => {
  if (level === "expert" || level === "advanced") return "advanced";
  if (level === "beginner" || level === "intermediate") return level;
  return "intermediate";
};

function sanitizeStringArray(val: unknown): string[] {
  if (!Array.isArray(val)) return [];
  return val
    .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
    .map((item) => item.trim());
}

export function normalizeExerciseName(rawName: string): string {
  return rawName.trim().replace(/\s+/g, " ");
}

function mergeUniqueStrings(existing: string[], incoming: string[]): string[] {
  if (incoming.length === 0) return existing;
  const seen = new Set(existing.map((item) => item.toLowerCase()));
  const merged = [...existing];
  for (const item of incoming) {
    const key = item.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      merged.push(item);
    }
  }
  return merged;
}

export function prepareExerciseSeedRecords(rawRecords: ExternalExercise[]): {
  records: NormalizedExerciseRecord[];
  totalRawRecords: number;
  invalidRecords: number;
  skippedDuplicates: number;
} {
  const deduped = new Map<string, NormalizedExerciseRecord>();
  let invalidRecords = 0;
  let skippedDuplicates = 0;

  for (const raw of rawRecords) {
    if (!raw || typeof raw !== "object") {
      invalidRecords++;
      continue;
    }

    const name = typeof raw.name === "string" ? normalizeExerciseName(raw.name) : "";
    if (!name || name.length > 200) {
      invalidRecords++;
      continue;
    }

    const category =
      typeof raw.category === "string" && raw.category.trim()
        ? raw.category.trim()
        : undefined;
    const equipment =
      typeof raw.equipment === "string" && raw.equipment.trim()
        ? raw.equipment.trim()
        : undefined;
    const primaryMuscles = sanitizeStringArray(raw.primaryMuscles);
    const secondaryMuscles = sanitizeStringArray(raw.secondaryMuscles);
    const instructions = sanitizeStringArray(raw.instructions);

    const dedupeKey = name.toLowerCase();
    const existing = deduped.get(dedupeKey);
    if (existing) {
      skippedDuplicates++;
      // Deterministically preserve useful metadata if the first record omitted optional fields
      if (!existing.category && category) {
        existing.category = category;
      }
      if (!existing.equipment && equipment) {
        existing.equipment = equipment;
      }
      existing.primaryMuscles = mergeUniqueStrings(existing.primaryMuscles, primaryMuscles);
      existing.secondaryMuscles = mergeUniqueStrings(existing.secondaryMuscles, secondaryMuscles);
      if (existing.instructions.length === 0 && instructions.length > 0) {
        existing.instructions = instructions;
      }
      const explicitActivity =
        normalizeActivityType(raw.activityType) ??
        (existing.activityType !== DEFAULT_ACTIVITY_TYPE
          ? existing.activityType
          : undefined);
      const mergedTaxonomy = deriveExerciseTaxonomy({
        primaryMuscles: existing.primaryMuscles,
        secondaryMuscles: existing.secondaryMuscles,
        category: existing.category,
        activityType: explicitActivity,
      });
      existing.activityType = mergedTaxonomy.activityType;
      existing.bodyParts = mergedTaxonomy.bodyParts;
      existing.targetMuscles = mergedTaxonomy.targetMuscles;
      continue;
    }

    const taxonomy = deriveExerciseTaxonomy({
      primaryMuscles,
      secondaryMuscles,
      category,
      activityType: raw.activityType,
    });

    deduped.set(dedupeKey, {
      name,
      category,
      equipment,
      primaryMuscles,
      secondaryMuscles,
      activityType: taxonomy.activityType,
      bodyParts: taxonomy.bodyParts,
      targetMuscles: taxonomy.targetMuscles,
      difficulty: mapDifficulty(raw.level),
      instructions,
    });
  }

  return {
    records: Array.from(deduped.values()),
    totalRawRecords: rawRecords.length,
    invalidRecords,
    skippedDuplicates,
  };
}

export async function runExerciseSeed(
  preloadedExercises?: ExternalExercise[]
): Promise<ExerciseSeedSummary> {
  const startedAt = Date.now();
  let exercises: ExternalExercise[];

  if (preloadedExercises) {
    exercises = preloadedExercises;
  } else {
    logger.info(`Fetching exercise dataset from ${DATASET_URL}...`);
    const response = await fetch(DATASET_URL, {
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new Error(
        `Failed to fetch exercise dataset: HTTP ${response.status} ${response.statusText}`
      );
    }
    const payload: unknown = await response.json();
    if (!Array.isArray(payload) || payload.length === 0) {
      throw new Error("Exercise dataset payload is empty or invalid.");
    }
    exercises = payload as ExternalExercise[];
  }

  const { records, totalRawRecords, invalidRecords, skippedDuplicates } =
    prepareExerciseSeedRecords(exercises);

  if (records.length === 0) {
    throw new Error("Exercise dataset validation produced 0 valid records; aborting seed.");
  }

  const totalBatches = Math.ceil(records.length / BATCH_SIZE);
  let inserted = 0;
  let updated = 0;
  let unchanged = 0;
  let failed = 0;

  logger.info("Executing batched Exercise bulk write...", {
    validRecords: records.length,
    totalBatches,
    batchSize: BATCH_SIZE,
  });

  for (let i = 0; i < records.length; i += BATCH_SIZE) {
    const batch = records.slice(i, i + BATCH_SIZE);
    const bulkOps = batch.map((ex) => ({
      updateOne: {
        filter: { name: ex.name },
        update: { $set: ex },
        upsert: true,
      },
    }));

    try {
      const result = await Exercise.bulkWrite(bulkOps, { ordered: false });
      const batchUpserted = result.upsertedCount || 0;
      const batchModified = result.modifiedCount || 0;
      const batchMatched = result.matchedCount || 0;

      inserted += batchUpserted;
      updated += batchModified;
      unchanged += Math.max(0, batchMatched - batchModified);
    } catch (error: any) {
      logger.error("Exercise bulkWrite batch failed", {
        batch: Math.floor(i / BATCH_SIZE) + 1,
        error: error?.message || String(error),
      });

      if (error?.result) {
        const batchUpserted = error.result.nUpserted || 0;
        const batchModified = error.result.nModified || 0;
        const batchMatched = error.result.nMatched || 0;
        inserted += batchUpserted;
        updated += batchModified;
        unchanged += Math.max(0, batchMatched - batchModified);
        failed += Math.max(0, batch.length - (batchUpserted + batchMatched));
      } else {
        failed += batch.length;
      }
    }
  }

  const summary: ExerciseSeedSummary = {
    totalRawRecords,
    validRecords: records.length,
    invalidRecords,
    skippedDuplicates,
    batches: totalBatches,
    inserted,
    updated,
    unchanged,
    failed,
    durationMs: Date.now() - startedAt,
  };

  logger.info("Exercise Seed Summary:", summary);

  if (failed > 0) {
    throw new Error(`Exercise seeding completed with ${failed} failed records.`);
  }

  return summary;
}

async function seedExercises(): Promise<void> {
  let exitCode = 0;
  try {
    logger.info("Connecting to MongoDB for standalone exercise seeding...");
    await mongoose.connect(env.mongoUri);
    logger.info("Connected to MongoDB.");

    await runExerciseSeed();
  } catch (error) {
    exitCode = 1;
    logger.error("Failed to seed exercises:", error);
  } finally {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
      logger.info("Disconnected from MongoDB.");
    }
    process.exit(exitCode);
  }
}

if (require.main === module) {
  seedExercises();
}
