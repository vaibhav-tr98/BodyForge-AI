import mongoose from "mongoose";
import request from "supertest";
import app from "../../app";
import { ACTIVITY_CATALOG_DEFINITIONS } from "../../data/activityCatalog";
import ActivityDefinition from "../../models/ActivityDefinition";
import Exercise from "../../models/Exercise";
import { generateToken } from "../../utils/generateToken";

describe("GET /api/activities — Non-Strength Activity Catalogue", () => {
  const testMongoUri =
    process.env.MONGO_URI && process.env.MONGO_URI.startsWith("mongodb")
      ? process.env.MONGO_URI.replace(/\/[^/?]+(\?|$)/, "/bodyforge_test_activity_routes$1")
      : "mongodb://127.0.0.1:27017/bodyforge_test_activity_routes";

  let authToken: string;

  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(testMongoUri);
    }

    await Promise.all([
      ActivityDefinition.deleteMany({}),
      Exercise.deleteMany({}),
    ]);

    await Promise.all([ActivityDefinition.init(), Exercise.init()]);

    await ActivityDefinition.create([
      ...ACTIVITY_CATALOG_DEFINITIONS,
      {
        slug: "retired-cardio-activity",
        name: "Retired Cardio Activity",
        description: "Inactive historical activity that should not appear in active reads.",
        activityType: "cardio",
        category: "deprecated",
        isActive: false,
        trackingProfile: "continuous_cardio",
        supportedMetrics: ["duration"],
        inputMode: "manual",
      },
    ]);

    await Exercise.create({
      name: "Barbell Back Squat",
      category: "strength",
      equipment: "barbell",
      primaryMuscles: ["quadriceps"],
      secondaryMuscles: ["glutes"],
      difficulty: "intermediate",
      instructions: ["Squat to depth and stand up."],
    });

    authToken = generateToken(new mongoose.Types.ObjectId().toString());
  });

  afterAll(async () => {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    }
  });

  it("enforces authentication on GET /api/activities", async () => {
    const missingAuth = await request(app).get("/api/activities");
    expect(missingAuth.status).toBe(401);
    expect(missingAuth.body.success).toBe(false);

    const malformedAuth = await request(app)
      .get("/api/activities")
      .set("Authorization", "Token abc123");
    expect(malformedAuth.status).toBe(401);
    expect(malformedAuth.body.success).toBe(false);

    const invalidJwt = await request(app)
      .get("/api/activities")
      .set("Authorization", "Bearer invalid.jwt.token");
    expect(invalidJwt.status).toBe(401);
    expect(invalidJwt.body.success).toBe(false);
  });

  it("returns active catalogue activities sorted stably with safe DTO serialization", async () => {
    const res = await request(app)
      .get("/api/activities")
      .set("Authorization", `Bearer ${authToken}`);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.total).toBe(18);
    expect(res.body.data.page).toBe(1);
    expect(res.body.data.limit).toBe(20);
    expect(res.body.data.totalPages).toBe(1);

    const activities = res.body.data.activities as Array<Record<string, unknown>>;
    expect(activities).toHaveLength(18);
    expect(activities.some((a) => a.slug === "retired-cardio-activity")).toBe(false);

    // Verify deterministic alphabetical sort by name
    const names = activities.map((a) => a.name as string);
    const sortedNames = [...names].sort((a, b) => a.localeCompare(b));
    expect(names).toEqual(sortedNames);

    // Verify DTO serialization omits internal database fields
    const walking = activities.find((a) => a.slug === "walking")!;
    expect(walking).toBeDefined();
    expect(walking).toMatchObject({
      slug: "walking",
      name: "Walking",
      activityType: "cardio",
      category: "low_impact",
      isActive: true,
      trackingProfile: "continuous_cardio",
      supportedMetrics: ["duration", "distance", "steps", "pace"],
      inputMode: "device_optional",
    });
    expect(typeof walking.id).toBe("string");
    expect(walking).not.toHaveProperty("_id");
    expect(walking).not.toHaveProperty("__v");
    expect(walking).not.toHaveProperty("createdAt");
    expect(walking).not.toHaveProperty("updatedAt");
  });

  it("filters cardio activities accurately", async () => {
    const res = await request(app)
      .get("/api/activities?activityType=cardio")
      .set("Authorization", `Bearer ${authToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data.total).toBe(12);
    expect(res.body.data.activities).toHaveLength(12);
    for (const item of res.body.data.activities) {
      expect(item.activityType).toBe("cardio");
      expect(item.isActive).toBe(true);
    }

    const slugs = res.body.data.activities.map((a: any) => a.slug);
    expect(slugs).toContain("walking");
    expect(slugs).toContain("outdoor-running");
    expect(slugs).toContain("sprint-intervals");
    expect(slugs).toContain("stair-climbing");
  });

  it("filters mobility activities accurately", async () => {
    const res = await request(app)
      .get("/api/activities?activityType=mobility")
      .set("Authorization", `Bearer ${authToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data.total).toBe(3);
    expect(res.body.data.activities.map((a: any) => a.name)).toEqual([
      "Dynamic Warm-up",
      "Mobility Flow",
      "Static Stretching",
    ]);
    for (const item of res.body.data.activities) {
      expect(item.activityType).toBe("mobility");
      expect(item.trackingProfile).toBe("timed_mobility");
    }
  });

  it("filters conditioning activities accurately", async () => {
    const res = await request(app)
      .get("/api/activities?activityType=conditioning")
      .set("Authorization", `Bearer ${authToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data.total).toBe(3);
    expect(res.body.data.activities.map((a: any) => a.name)).toEqual([
      "Circuit Training",
      "HIIT",
      "Plyometric Conditioning",
    ]);
    for (const item of res.body.data.activities) {
      expect(item.activityType).toBe("conditioning");
      expect(item.trackingProfile).toBe("round_based_conditioning");
    }
  });

  it("supports trackingProfile, search query q, combined filters, and pagination", async () => {
    const runningSearch = await request(app)
      .get("/api/activities?activityType=cardio&q=running")
      .set("Authorization", `Bearer ${authToken}`);

    expect(runningSearch.status).toBe(200);
    expect(runningSearch.body.data.total).toBe(2);
    expect(runningSearch.body.data.activities.map((a: any) => a.slug)).toEqual([
      "outdoor-running",
      "treadmill-running",
    ]);

    const intervalCardio = await request(app)
      .get("/api/activities?trackingProfile=interval_cardio")
      .set("Authorization", `Bearer ${authToken}`);

    expect(intervalCardio.status).toBe(200);
    expect(intervalCardio.body.data.activities.map((a: any) => a.slug)).toEqual([
      "jump-rope",
      "sprint-intervals",
    ]);

    const page1 = await request(app)
      .get("/api/activities?activityType=cardio&page=1&limit=5")
      .set("Authorization", `Bearer ${authToken}`);
    const page2 = await request(app)
      .get("/api/activities?activityType=cardio&page=2&limit=5")
      .set("Authorization", `Bearer ${authToken}`);
    const page3 = await request(app)
      .get("/api/activities?activityType=cardio&page=3&limit=5")
      .set("Authorization", `Bearer ${authToken}`);

    expect(page1.status).toBe(200);
    expect(page2.status).toBe(200);
    expect(page3.status).toBe(200);
    expect(page1.body.data.total).toBe(12);
    expect(page1.body.data.totalPages).toBe(3);
    expect(page1.body.data.activities).toHaveLength(5);
    expect(page2.body.data.activities).toHaveLength(5);
    expect(page3.body.data.activities).toHaveLength(2);

    const allPaginatedSlugs = [
      ...page1.body.data.activities,
      ...page2.body.data.activities,
      ...page3.body.data.activities,
    ].map((a: any) => a.slug);
    expect(new Set(allPaginatedSlugs).size).toBe(12);
  });

  it("rejects invalid query parameters with 400", async () => {
    const tooLongQuery = "a".repeat(101);
    const invalidUrls = [
      "/api/activities?activityType=strength",
      "/api/activities?activityType=yoga",
      "/api/activities?trackingProfile=gps_only",
      "/api/activities?page=0",
      "/api/activities?page=abc",
      "/api/activities?limit=0",
      "/api/activities?limit=101",
      `/api/activities?q=${tooLongQuery}`,
      "/api/activities?unexpectedParam=true",
    ];

    for (const url of invalidUrls) {
      const res = await request(app)
        .get(url)
        .set("Authorization", `Bearer ${authToken}`);
      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    }
  });

  it("leaves existing exercise endpoints completely unaffected", async () => {
    const res = await request(app).get("/api/exercises?bodyPart=legs");

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.exercises.map((e: any) => e.name)).toEqual([
      "Barbell Back Squat",
    ]);
  });
});
