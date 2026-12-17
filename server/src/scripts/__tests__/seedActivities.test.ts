import ActivityDefinition from "../../models/ActivityDefinition";
import { ACTIVITY_CATALOG_DEFINITIONS } from "../../data/activityCatalog";
import {
  buildActivityUpsertOperation,
  parseActivitySeedCliArgs,
  prepareActivitySeedRecords,
  runActivitySeed,
  verifyActivityCatalog,
} from "../seedActivities";

describe("Activity Catalogue Seed Script", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("validates, normalizes, and deduplicates activity records deterministically by slug", () => {
    const prepared = prepareActivitySeedRecords([
      {
        slug: " Walking ",
        name: " Walking ",
        description: " Steady walk. ",
        activityType: "cardio",
        category: " low_impact ",
        isActive: true,
        trackingProfile: "continuous_cardio",
        supportedMetrics: ["duration", "distance", "duration" as any],
        inputMode: "device_optional",
      },
      {
        slug: "walking",
        name: "Duplicate Walking",
        description: "Should be ignored as duplicate slug.",
        activityType: "cardio",
        isActive: true,
        trackingProfile: "continuous_cardio",
        supportedMetrics: ["duration"],
        inputMode: "manual",
      },
      {
        slug: "Bad Slug!",
        name: "Bad",
        description: "Invalid slug.",
        activityType: "cardio",
        trackingProfile: "continuous_cardio",
        supportedMetrics: ["duration"],
      },
      {
        slug: "empty-metrics",
        name: "Empty Metrics",
        description: "No metrics.",
        activityType: "mobility",
        trackingProfile: "timed_mobility",
        supportedMetrics: [],
      },
    ]);

    expect(prepared.totalRawRecords).toBe(4);
    expect(prepared.validRecords).toBe(1);
    expect(prepared.invalidRecords).toBe(2);
    expect(prepared.skippedDuplicates).toBe(1);
    expect(prepared.records[0]).toEqual({
      slug: "walking",
      name: "Walking",
      description: "Steady walk.",
      activityType: "cardio",
      category: "low_impact",
      isActive: true,
      trackingProfile: "continuous_cardio",
      supportedMetrics: ["duration", "distance"],
      inputMode: "device_optional",
    });
  });

  it("builds idempotent slug-keyed $set upsert operations without overwriting unrelated fields", () => {
    const record = ACTIVITY_CATALOG_DEFINITIONS[0];
    const op = buildActivityUpsertOperation(record);

    expect(op.updateOne.filter).toEqual({ slug: record.slug });
    expect(op.updateOne.upsert).toBe(true);
    expect(op.updateOne.update.$set).toEqual({
      slug: record.slug,
      name: record.name,
      description: record.description,
      activityType: record.activityType,
      category: record.category,
      isActive: record.isActive,
      trackingProfile: record.trackingProfile,
      supportedMetrics: record.supportedMetrics,
      inputMode: record.inputMode,
    });
    expect(Object.keys(op.updateOne.update)).not.toContain("$setOnInsert");
  });

  it("prevents duplicates and converges cleanly across repeated seed executions", async () => {
    const store = new Map<string, Record<string, unknown>>();

    const bulkSpy = jest
      .spyOn(ActivityDefinition, "bulkWrite")
      .mockImplementation(async (ops: any[]) => {
        let upsertedCount = 0;
        let matchedCount = 0;
        let modifiedCount = 0;

        for (const op of ops) {
          const slug = op.updateOne.filter.slug as string;
          const setFields = op.updateOne.update.$set as Record<string, unknown>;
          const existing = store.get(slug);

          if (!existing) {
            store.set(slug, { ...setFields, customUserPreference: "keep-me" });
            upsertedCount++;
          } else {
            matchedCount++;
            const changed = Object.entries(setFields).some(
              ([k, v]) => JSON.stringify(existing[k]) !== JSON.stringify(v)
            );
            if (changed) {
              store.set(slug, { ...existing, ...setFields });
              modifiedCount++;
            }
          }
        }

        return { upsertedCount, matchedCount, modifiedCount } as any;
      });

    const firstRun = await runActivitySeed();
    expect(firstRun.validRecords).toBe(18);
    expect(firstRun.inserted).toBe(18);
    expect(firstRun.updated).toBe(0);
    expect(firstRun.failed).toBe(0);
    expect(store.size).toBe(18);

    const secondRun = await runActivitySeed();
    expect(secondRun.validRecords).toBe(18);
    expect(secondRun.inserted).toBe(0);
    expect(secondRun.updated).toBe(0);
    expect(secondRun.unchanged).toBe(18);
    expect(secondRun.failed).toBe(0);
    expect(store.size).toBe(18);
    expect(store.get("walking")?.customUserPreference).toBe("keep-me");
    expect(bulkSpy).toHaveBeenCalledTimes(2);
  });

  it("supports verification-only mode cleanly when matching or detecting drift/missing slugs", async () => {
    expect(parseActivitySeedCliArgs([])).toEqual({ verifyOnly: false });
    expect(parseActivitySeedCliArgs(["--verify-only"])).toEqual({ verifyOnly: true });

    const leanMock = jest
      .fn()
      .mockResolvedValueOnce([...ACTIVITY_CATALOG_DEFINITIONS])
      .mockResolvedValueOnce(
        ACTIVITY_CATALOG_DEFINITIONS.slice(1).map((item) =>
          item.slug === "outdoor-running"
            ? { ...item, supportedMetrics: ["duration"] }
            : item
        )
      );

    jest.spyOn(ActivityDefinition, "find").mockReturnValue({
      lean: () => ({
        exec: leanMock,
      }),
    } as any);

    const okResult = await verifyActivityCatalog();
    expect(okResult).toEqual({
      expectedCount: 18,
      existingCount: 18,
      missingSlugs: [],
      driftedSlugs: [],
      passed: true,
    });

    const driftResult = await verifyActivityCatalog();
    expect(driftResult.passed).toBe(false);
    expect(driftResult.missingSlugs).toEqual(["walking"]);
    expect(driftResult.driftedSlugs).toEqual(["outdoor-running"]);
  });
});
