import mongoose from "mongoose";
import connectDB from "../config/db";
import { env } from "../config/env";
import {
  ACTIVITY_CATALOG_DEFINITIONS,
  ACTIVITY_INPUT_MODES,
  ACTIVITY_SLUG_REGEX,
  ActivityDefinitionSeedInput,
  ActivityInputMode,
  CATALOG_ACTIVITY_TYPES,
  CatalogActivityType,
  SUPPORTED_ACTIVITY_METRICS,
  SupportedActivityMetric,
  TRACKING_PROFILES,
  TrackingProfile,
} from "../data/activityCatalog";
import ActivityDefinition from "../models/ActivityDefinition";
import logger from "../utils/logger";

export interface ActivitySeedPreparationResult {
  records: ActivityDefinitionSeedInput[];
  totalRawRecords: number;
  validRecords: number;
  invalidRecords: number;
  skippedDuplicates: number;
}

export interface ActivitySeedSummary {
  totalRawRecords: number;
  validRecords: number;
  invalidRecords: number;
  skippedDuplicates: number;
  inserted: number;
  updated: number;
  unchanged: number;
  failed: number;
  batches: number;
}

export interface ActivityVerificationResult {
  expectedCount: number;
  existingCount: number;
  missingSlugs: string[];
  driftedSlugs: string[];
  passed: boolean;
}

const isNonEmptyString = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0;

const isCatalogActivityType = (value: unknown): value is CatalogActivityType =>
  typeof value === "string" &&
  (CATALOG_ACTIVITY_TYPES as readonly string[]).includes(value);

const isTrackingProfile = (value: unknown): value is TrackingProfile =>
  typeof value === "string" &&
  (TRACKING_PROFILES as readonly string[]).includes(value);

const isSupportedMetric = (value: unknown): value is SupportedActivityMetric =>
  typeof value === "string" &&
  (SUPPORTED_ACTIVITY_METRICS as readonly string[]).includes(value);

const isInputMode = (value: unknown): value is ActivityInputMode =>
  typeof value === "string" &&
  (ACTIVITY_INPUT_MODES as readonly string[]).includes(value);

export function prepareActivitySeedRecords(
  rawRecords: ReadonlyArray<Partial<ActivityDefinitionSeedInput>> = ACTIVITY_CATALOG_DEFINITIONS
): ActivitySeedPreparationResult {
  const seenSlugs = new Set<string>();
  const records: ActivityDefinitionSeedInput[] = [];
  let invalidRecords = 0;
  let skippedDuplicates = 0;

  for (const raw of rawRecords) {
    if (
      !raw ||
      !isNonEmptyString(raw.slug) ||
      !isNonEmptyString(raw.name) ||
      !isNonEmptyString(raw.description) ||
      !isCatalogActivityType(raw.activityType) ||
      !isTrackingProfile(raw.trackingProfile) ||
      !Array.isArray(raw.supportedMetrics)
    ) {
      invalidRecords++;
      continue;
    }

    const normalizedSlug = raw.slug.trim().toLowerCase();
    if (!ACTIVITY_SLUG_REGEX.test(normalizedSlug)) {
      invalidRecords++;
      continue;
    }

    const normalizedInputMode: ActivityInputMode =
      raw.inputMode === undefined
        ? "manual"
        : isInputMode(raw.inputMode)
          ? raw.inputMode
          : ("" as ActivityInputMode);

    if (!normalizedInputMode) {
      invalidRecords++;
      continue;
    }

    const uniqueMetrics: SupportedActivityMetric[] = [];
    const metricSet = new Set<SupportedActivityMetric>();
    let hasInvalidMetric = false;

    for (const metric of raw.supportedMetrics) {
      if (!isSupportedMetric(metric)) {
        hasInvalidMetric = true;
        break;
      }
      if (!metricSet.has(metric)) {
        metricSet.add(metric);
        uniqueMetrics.push(metric);
      }
    }

    if (hasInvalidMetric || uniqueMetrics.length === 0) {
      invalidRecords++;
      continue;
    }

    if (seenSlugs.has(normalizedSlug)) {
      skippedDuplicates++;
      continue;
    }

    seenSlugs.add(normalizedSlug);

    const trimmedCategory =
      typeof raw.category === "string" && raw.category.trim().length > 0
        ? raw.category.trim()
        : undefined;

    records.push({
      slug: normalizedSlug,
      name: raw.name.trim(),
      description: raw.description.trim(),
      activityType: raw.activityType,
      ...(trimmedCategory !== undefined ? { category: trimmedCategory } : {}),
      isActive: typeof raw.isActive === "boolean" ? raw.isActive : true,
      trackingProfile: raw.trackingProfile,
      supportedMetrics: uniqueMetrics,
      inputMode: normalizedInputMode,
    });
  }

  return {
    records,
    totalRawRecords: rawRecords.length,
    validRecords: records.length,
    invalidRecords,
    skippedDuplicates,
  };
}

export function buildActivityUpsertOperation(record: ActivityDefinitionSeedInput) {
  const managedFields: Record<string, unknown> = {
    slug: record.slug,
    name: record.name,
    description: record.description,
    activityType: record.activityType,
    isActive: record.isActive,
    trackingProfile: record.trackingProfile,
    supportedMetrics: record.supportedMetrics,
    inputMode: record.inputMode,
  };

  if (record.category !== undefined) {
    managedFields.category = record.category;
  }

  return {
    updateOne: {
      filter: { slug: record.slug },
      update: {
        $set: managedFields,
        ...(record.category === undefined ? { $unset: { category: "" } } : {}),
      },
      upsert: true,
    },
  };
}

export async function runActivitySeed(
  rawRecords: ReadonlyArray<Partial<ActivityDefinitionSeedInput>> = ACTIVITY_CATALOG_DEFINITIONS,
  batchSize = 50
): Promise<ActivitySeedSummary> {
  const prepared = prepareActivitySeedRecords(rawRecords);
  let inserted = 0;
  let updated = 0;
  let unchanged = 0;
  let failed = 0;
  let batches = 0;

  for (let i = 0; i < prepared.records.length; i += batchSize) {
    const batch = prepared.records.slice(i, i + batchSize);
    batches++;
    const ops = batch.map(buildActivityUpsertOperation);

    try {
      const result = await ActivityDefinition.bulkWrite(ops, { ordered: false });
      const batchInserted = result.upsertedCount ?? 0;
      const batchUpdated = result.modifiedCount ?? 0;
      const batchMatched = result.matchedCount ?? 0;

      inserted += batchInserted;
      updated += batchUpdated;
      unchanged += Math.max(0, batchMatched - batchUpdated);
    } catch (error) {
      failed += batch.length;
      logger.error("Activity seed batch failed:", error);
    }
  }

  return {
    totalRawRecords: prepared.totalRawRecords,
    validRecords: prepared.validRecords,
    invalidRecords: prepared.invalidRecords,
    skippedDuplicates: prepared.skippedDuplicates,
    inserted,
    updated,
    unchanged,
    failed,
    batches,
  };
}

const metricsEqual = (
  expected: ReadonlyArray<string>,
  actual: ReadonlyArray<string> | undefined
): boolean => {
  if (!Array.isArray(actual) || expected.length !== actual.length) {
    return false;
  }
  return expected.every((metric, idx) => actual[idx] === metric);
};

export async function verifyActivityCatalog(
  rawRecords: ReadonlyArray<Partial<ActivityDefinitionSeedInput>> = ACTIVITY_CATALOG_DEFINITIONS
): Promise<ActivityVerificationResult> {
  const prepared = prepareActivitySeedRecords(rawRecords);
  const expectedSlugs = prepared.records.map((r) => r.slug);

  const existingDocs = await ActivityDefinition.find({
    slug: { $in: expectedSlugs },
  })
    .lean()
    .exec();

  const existingBySlug = new Map(existingDocs.map((doc) => [doc.slug, doc]));
  const missingSlugs: string[] = [];
  const driftedSlugs: string[] = [];

  for (const expected of prepared.records) {
    const existing = existingBySlug.get(expected.slug);
    if (!existing) {
      missingSlugs.push(expected.slug);
      continue;
    }

    const matches =
      existing.name === expected.name &&
      existing.description === expected.description &&
      existing.activityType === expected.activityType &&
      (existing.category ?? undefined) === expected.category &&
      existing.isActive === expected.isActive &&
      existing.trackingProfile === expected.trackingProfile &&
      existing.inputMode === expected.inputMode &&
      metricsEqual(expected.supportedMetrics, existing.supportedMetrics);

    if (!matches) {
      driftedSlugs.push(expected.slug);
    }
  }

  return {
    expectedCount: prepared.records.length,
    existingCount: existingDocs.length,
    missingSlugs,
    driftedSlugs,
    passed:
      prepared.invalidRecords === 0 &&
      missingSlugs.length === 0 &&
      driftedSlugs.length === 0,
  };
}

export function parseActivitySeedCliArgs(argv: string[]): { verifyOnly: boolean } {
  return {
    verifyOnly: argv.includes("--verify-only"),
  };
}

export async function runActivitySeedCli(argv: string[] = process.argv.slice(2)): Promise<void> {
  const { verifyOnly } = parseActivitySeedCliArgs(argv);

  await connectDB(env.mongoUri);
  try {
    if (verifyOnly) {
      const verification = await verifyActivityCatalog();
      logger.info("Activity catalogue verification result:", verification);
      if (!verification.passed) {
        process.exitCode = 1;
      }
      return;
    }

    const summary = await runActivitySeed();
    logger.info("Activity catalogue seed complete:", summary);
    if (summary.failed > 0 || summary.invalidRecords > 0) {
      process.exitCode = 1;
    }
  } finally {
    await mongoose.connection.close();
  }
}

if (require.main === module) {
  runActivitySeedCli().catch((error) => {
    logger.error("Activity seed CLI failed:", error);
    process.exit(1);
  });
}
