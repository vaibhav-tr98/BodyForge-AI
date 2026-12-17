import mongoose from "mongoose";
import {
  ACTIVITY_CATALOG_DEFINITIONS,
  ACTIVITY_INPUT_MODES,
  CATALOG_ACTIVITY_TYPES,
  SUPPORTED_ACTIVITY_METRICS,
  TRACKING_PROFILES,
} from "../../data/activityCatalog";
import ActivityDefinition from "../ActivityDefinition";

describe("ActivityDefinition Model & Catalogue Dataset", () => {
  const testMongoUri =
    process.env.MONGO_URI && process.env.MONGO_URI.startsWith("mongodb")
      ? process.env.MONGO_URI.replace(/\/[^/?]+(\?|$)/, "/bodyforge_test_activity_model$1")
      : "mongodb://127.0.0.1:27017/bodyforge_test_activity_model";

  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(testMongoUri);
    }
    await ActivityDefinition.deleteMany({});
    await ActivityDefinition.init();
  });

  afterEach(async () => {
    await ActivityDefinition.deleteMany({});
  });

  afterAll(async () => {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    }
  });

  it("contains all 18 expected catalogue activities with valid unique slugs and capabilities", () => {
    expect(ACTIVITY_CATALOG_DEFINITIONS).toHaveLength(18);

    const cardioNames = ACTIVITY_CATALOG_DEFINITIONS.filter(
      (a) => a.activityType === "cardio"
    ).map((a) => a.name);
    const mobilityNames = ACTIVITY_CATALOG_DEFINITIONS.filter(
      (a) => a.activityType === "mobility"
    ).map((a) => a.name);
    const conditioningNames = ACTIVITY_CATALOG_DEFINITIONS.filter(
      (a) => a.activityType === "conditioning"
    ).map((a) => a.name);

    expect(cardioNames).toEqual([
      "Walking",
      "Outdoor Running",
      "Treadmill Running",
      "Sprint Intervals",
      "Outdoor Cycling",
      "Stationary Cycling",
      "Swimming",
      "Jump Rope",
      "Rowing",
      "Elliptical",
      "Hiking",
      "Stair Climbing",
    ]);
    expect(mobilityNames).toEqual([
      "Dynamic Warm-up",
      "Static Stretching",
      "Mobility Flow",
    ]);
    expect(conditioningNames).toEqual([
      "HIIT",
      "Circuit Training",
      "Plyometric Conditioning",
    ]);

    const slugs = ACTIVITY_CATALOG_DEFINITIONS.map((a) => a.slug);
    expect(new Set(slugs).size).toBe(ACTIVITY_CATALOG_DEFINITIONS.length);

    for (const def of ACTIVITY_CATALOG_DEFINITIONS) {
      const doc = new ActivityDefinition(def);
      const err = doc.validateSync();
      expect(err).toBeUndefined();
    }
  });

  it("accepts all valid activity types, tracking profiles, metrics, and input modes", () => {
    for (const activityType of CATALOG_ACTIVITY_TYPES) {
      const doc = new ActivityDefinition({
        slug: `valid-${activityType}`,
        name: `Valid ${activityType}`,
        description: "Test activity definition.",
        activityType,
        trackingProfile: "continuous_cardio",
        supportedMetrics: ["duration"],
        inputMode: "manual",
      });
      expect(doc.validateSync()).toBeUndefined();
    }

    for (const trackingProfile of TRACKING_PROFILES) {
      const doc = new ActivityDefinition({
        slug: `profile-${trackingProfile.replace(/_/g, "-")}`,
        name: `Profile ${trackingProfile}`,
        description: "Test profile.",
        activityType: "cardio",
        trackingProfile,
        supportedMetrics: ["duration", "perceived_exertion"],
        inputMode: "device_optional",
      });
      expect(doc.validateSync()).toBeUndefined();
    }

    for (const inputMode of ACTIVITY_INPUT_MODES) {
      const doc = new ActivityDefinition({
        slug: `input-${inputMode.replace(/_/g, "-")}`,
        name: `Input ${inputMode}`,
        description: "Test input mode.",
        activityType: "mobility",
        trackingProfile: "timed_mobility",
        supportedMetrics: [...SUPPORTED_ACTIVITY_METRICS],
        inputMode,
      });
      expect(doc.validateSync()).toBeUndefined();
    }
  });

  it("rejects invalid activity types, tracking profiles, input modes, and malformed slugs", () => {
    const invalidActivityType = new ActivityDefinition({
      slug: "barbell-squat",
      name: "Barbell Squat",
      description: "Strength exercise.",
      activityType: "strength",
      trackingProfile: "continuous_cardio",
      supportedMetrics: ["duration"],
      inputMode: "manual",
    });
    expect(invalidActivityType.validateSync()?.errors.activityType).toBeDefined();

    const invalidProfile = new ActivityDefinition({
      slug: "bad-profile",
      name: "Bad Profile",
      description: "Invalid profile test.",
      activityType: "cardio",
      trackingProfile: "gps_only",
      supportedMetrics: ["duration"],
      inputMode: "manual",
    });
    expect(invalidProfile.validateSync()?.errors.trackingProfile).toBeDefined();

    const invalidInputMode = new ActivityDefinition({
      slug: "bad-input-mode",
      name: "Bad Input Mode",
      description: "Invalid input mode test.",
      activityType: "cardio",
      trackingProfile: "continuous_cardio",
      supportedMetrics: ["duration"],
      inputMode: "automatic_only",
    });
    expect(invalidInputMode.validateSync()?.errors.inputMode).toBeDefined();

    const invalidSlug = new ActivityDefinition({
      slug: "invalid slug!",
      name: "Invalid Slug",
      description: "Malformed slug.",
      activityType: "cardio",
      trackingProfile: "continuous_cardio",
      supportedMetrics: ["duration"],
      inputMode: "manual",
    });
    expect(invalidSlug.validateSync()?.errors.slug).toBeDefined();
  });

  it("rejects empty, missing, duplicate, and unknown supportedMetrics", () => {
    const missingMetrics = new ActivityDefinition({
      slug: "missing-metrics",
      name: "Missing Metrics",
      description: "Missing metrics test.",
      activityType: "cardio",
      trackingProfile: "continuous_cardio",
      inputMode: "manual",
    });
    expect(missingMetrics.validateSync()?.errors.supportedMetrics).toBeDefined();

    const emptyMetrics = new ActivityDefinition({
      slug: "empty-metrics",
      name: "Empty Metrics",
      description: "Empty metrics test.",
      activityType: "cardio",
      trackingProfile: "continuous_cardio",
      supportedMetrics: [],
      inputMode: "manual",
    });
    expect(emptyMetrics.validateSync()?.errors.supportedMetrics).toBeDefined();

    const duplicateMetrics = new ActivityDefinition({
      slug: "dup-metrics",
      name: "Duplicate Metrics",
      description: "Duplicate metrics test.",
      activityType: "cardio",
      trackingProfile: "continuous_cardio",
      supportedMetrics: ["duration", "duration"],
      inputMode: "manual",
    });
    expect(duplicateMetrics.validateSync()?.errors.supportedMetrics).toBeDefined();

    const invalidMetric = new ActivityDefinition({
      slug: "invalid-metric",
      name: "Invalid Metric",
      description: "Invalid metric test.",
      activityType: "cardio",
      trackingProfile: "continuous_cardio",
      supportedMetrics: ["duration", "one_rep_max"],
      inputMode: "manual",
    });
    const validationErr = invalidMetric.validateSync();
    expect(validationErr).toBeDefined();
    expect(
      Object.keys(validationErr!.errors).some((k) => k.startsWith("supportedMetrics"))
    ).toBe(true);
  });

  it("enforces unique slug constraint in MongoDB", async () => {
    await ActivityDefinition.create({
      slug: "walking",
      name: "Walking",
      description: "Steady outdoor walk.",
      activityType: "cardio",
      trackingProfile: "continuous_cardio",
      supportedMetrics: ["duration", "distance", "steps", "pace"],
      inputMode: "device_optional",
    });

    await expect(
      ActivityDefinition.create({
        slug: "walking",
        name: "Walking Duplicate",
        description: "Duplicate slug should fail.",
        activityType: "cardio",
        trackingProfile: "continuous_cardio",
        supportedMetrics: ["duration"],
        inputMode: "manual",
      })
    ).rejects.toMatchObject({ code: 11000 });
  });
});
