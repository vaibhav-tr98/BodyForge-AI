import request from "supertest";
import app from "../../app";
import Food from "../../models/Food";
import Exercise from "../../models/Exercise";
import { catalogReadinessService } from "../catalogReadiness.service";
import { prepareFoodSeedRecords, runFoodSeed } from "../../scripts/seedFoods";
import {
  mapDifficulty,
  prepareExerciseSeedRecords,
  runExerciseSeed,
} from "../../scripts/seedExercises";
import { parseCatalogCliArgs } from "../../scripts/seedAll";
import { nutritionService } from "../nutrition.service";
import { foodService } from "../food.service";
import { foodRepository } from "../../repositories/food.repository";
import { AIProvider } from "../aiProvider.service";
import { visionService } from "../vision/vision.service";

describe("Task 2E — Catalog Readiness, Seed Scripts & Nutrition Empty-Catalog Guard", () => {
  afterEach(() => {
    catalogReadinessService.invalidateCache();
    jest.restoreAllMocks();
  });

  describe("prepareFoodSeedRecords & runFoodSeed", () => {
    it("merges primary and secondary datasets, validates records, and deduplicates by name", () => {
      const result = prepareFoodSeedRecords(
        [
          {
            name: " Oats ",
            category: "Grains",
            baseQuantity: 100,
            baseUnit: "g",
            calories: 389,
            protein: 16.9,
            carbs: 66.3,
            fat: 6.9,
            source: "USDA",
          },
          {
            name: "",
            category: "Invalid",
            baseQuantity: 100,
            baseUnit: "g",
            calories: 10,
            protein: 1,
            carbs: 1,
            fat: 1,
            source: "USDA",
          },
        ],
        [
          {
            name: "Oats",
            category: "Grains",
            baseQuantity: 100,
            baseUnit: "g",
            calories: 389,
            protein: 16.9,
            carbs: 66.3,
            fat: 6.9,
            source: "MVP",
          },
          {
            name: "Idli",
            aliases: ["steamed rice cake"],
            category: "South Indian",
            baseQuantity: 100,
            baseUnit: "g",
            calories: 146,
            protein: 4.5,
            carbs: 30,
            fat: 0.4,
            source: "MVP",
          },
        ]
      );

      expect(result.totalRawRecords).toBe(4);
      expect(result.invalidRecords).toBe(1);
      expect(result.skippedDuplicates).toBe(1);
      expect(result.records.map((r) => r.name)).toEqual(["Oats", "Idli"]);
    });

    it("executes idempotent batched Food.bulkWrite upserts with summary counts", async () => {
      const bulkSpy = jest
        .spyOn(Food, "bulkWrite")
        .mockResolvedValue({ upsertedCount: 10, matchedCount: 0 } as any);

      const summary = await runFoodSeed();
      expect(bulkSpy).toHaveBeenCalled();
      expect(summary.validRecords).toBeGreaterThan(7850);
      expect(summary.failed).toBe(0);
      expect(summary.batches).toBeGreaterThanOrEqual(8);
    });
  });

  describe("prepareExerciseSeedRecords & runExerciseSeed", () => {
    it("normalizes, validates, deduplicates, and batches exercise upserts", async () => {
      expect(mapDifficulty("expert")).toBe("advanced");
      expect(mapDifficulty("beginner")).toBe("beginner");
      expect(mapDifficulty("unknown")).toBe("intermediate");

      const prepared = prepareExerciseSeedRecords([
        { name: "Bench Press", level: "intermediate", primaryMuscles: ["chest"], instructions: ["Press"] },
        { name: "Bench Press", level: "beginner", primaryMuscles: ["chest"], instructions: [] },
        { name: "", level: "beginner" },
      ]);
      expect(prepared.records).toHaveLength(1);
      expect(prepared.invalidRecords).toBe(1);
      expect(prepared.skippedDuplicates).toBe(1);

      const bulkSpy = jest
        .spyOn(Exercise, "bulkWrite")
        .mockResolvedValue({ upsertedCount: 1, modifiedCount: 0, matchedCount: 0 } as any);

      const summary = await runExerciseSeed([
        { name: "Squat", level: "expert", primaryMuscles: ["quadriceps"], equipment: "barbell" },
      ]);

      expect(bulkSpy).toHaveBeenCalledTimes(1);
      expect(summary.validRecords).toBe(1);
      expect(summary.inserted).toBe(1);
      expect(summary.failed).toBe(0);
    });

    it("deduplicates case-only and irregular-whitespace exercise names deterministically while preserving useful fields", () => {
      const prepared = prepareExerciseSeedRecords([
        {
          name: "  Incline   Dumbbell Press ",
          level: "intermediate",
          primaryMuscles: ["chest"],
          instructions: [],
        },
        {
          name: "incline dumbbell press",
          level: "beginner",
          category: "strength",
          equipment: "dumbbell",
          primaryMuscles: ["Chest", "shoulders"],
          secondaryMuscles: ["triceps"],
          instructions: ["Press dumbbells upward."],
        },
        {
          name: "Barbell Row",
          level: "intermediate",
          primaryMuscles: ["middle back"],
          instructions: ["Pull bar to waist."],
        },
        {
          name: "barbell row",
          level: "advanced",
          primaryMuscles: ["middle back"],
          instructions: ["Different instruction"],
        },
      ]);

      expect(prepared.skippedDuplicates).toBe(2);
      expect(prepared.records).toHaveLength(2);

      const incline = prepared.records[0];
      expect(incline.name).toBe("Incline Dumbbell Press");
      expect(incline.difficulty).toBe("intermediate");
      expect(incline.category).toBe("strength");
      expect(incline.equipment).toBe("dumbbell");
      expect(incline.primaryMuscles).toEqual(["chest", "shoulders"]);
      expect(incline.secondaryMuscles).toEqual(["triceps"]);
      expect(incline.instructions).toEqual(["Press dumbbells upward."]);

      const row = prepared.records[1];
      expect(row.name).toBe("Barbell Row");
      expect(row.instructions).toEqual(["Pull bar to waist."]);

      // Verify normalized taxonomy on merged compound records
      expect(incline.activityType).toBe("strength");
      expect(incline.bodyParts).toEqual(["chest", "shoulders", "arms"]);
      expect(incline.targetMuscles).toEqual(["chest", "shoulders", "triceps"]);
      expect(row.activityType).toBe("strength");
      expect(row.bodyParts).toEqual(["back"]);
      expect(row.targetMuscles).toEqual(["middle_back"]);
    });

    it("produces deterministic normalized taxonomy across repeated seed runs and handles unknown muscles safely", async () => {
      const sampleInputs = [
        {
          name: "Barbell Back Squat",
          category: "strength",
          equipment: "barbell",
          level: "intermediate",
          primaryMuscles: ["quadriceps"],
          secondaryMuscles: ["glutes", "hamstrings", "lower back", "unknown_stabilizer"],
          instructions: ["Squat down and drive up."],
        },
        {
          name: "Kettlebell Thruster",
          category: "olympic weightlifting",
          equipment: "kettlebell",
          level: "advanced",
          primaryMuscles: ["quadriceps", "shoulders"],
          secondaryMuscles: ["triceps", "glutes"],
          instructions: ["Squat and press overhead."],
        },
        {
          name: "Mystery Mobility Drill",
          category: "stretching",
          equipment: "body only",
          level: "beginner",
          primaryMuscles: ["mystery_tissue"],
          secondaryMuscles: [],
          instructions: ["Move gently."],
        },
      ];

      const run1 = prepareExerciseSeedRecords(sampleInputs);
      const run2 = prepareExerciseSeedRecords(sampleInputs);
      expect(run1).toEqual(run2);
      expect(run1.records[0]).toMatchObject({
        name: "Barbell Back Squat",
        primaryMuscles: ["quadriceps"],
        secondaryMuscles: ["glutes", "hamstrings", "lower back", "unknown_stabilizer"],
        activityType: "strength",
        bodyParts: ["back", "legs"],
        targetMuscles: ["quadriceps", "glutes", "hamstrings", "lower_back"],
      });
      expect(run1.records[1]).toMatchObject({
        name: "Kettlebell Thruster",
        activityType: "strength",
        bodyParts: ["shoulders", "arms", "legs", "full_body"],
        targetMuscles: ["quadriceps", "shoulders", "triceps", "glutes"],
      });
      expect(run1.records[2]).toMatchObject({
        name: "Mystery Mobility Drill",
        activityType: "mobility",
        bodyParts: [],
        targetMuscles: [],
      });

      const bulkSpy = jest
        .spyOn(Exercise, "bulkWrite")
        .mockResolvedValue({ upsertedCount: 0, modifiedCount: 0, matchedCount: 3 } as any);

      const summary = await runExerciseSeed(sampleInputs);
      expect(bulkSpy).toHaveBeenCalledTimes(1);
      const ops = bulkSpy.mock.calls[0][0] as Array<{
        updateOne: { filter: { name: string }; update: { $set: any }; upsert: boolean };
      }>;
      expect(ops[0].updateOne.upsert).toBe(true);
      expect(ops[0].updateOne.update.$set.bodyParts).toEqual(["back", "legs"]);
      expect(ops[0].updateOne.update.$set.targetMuscles).toEqual([
        "quadriceps",
        "glutes",
        "hamstrings",
        "lower_back",
      ]);
      expect(summary.unchanged).toBe(3);
    });
  });

  describe("parseCatalogCliArgs", () => {
    it("parses --verify-only, --foods-only, --exercises-only, and default flags", () => {
      expect(parseCatalogCliArgs([])).toEqual({
        foods: true,
        exercises: true,
        verifyOnly: false,
      });
      expect(parseCatalogCliArgs(["--foods-only"])).toEqual({
        foods: true,
        exercises: false,
        verifyOnly: false,
      });
      expect(parseCatalogCliArgs(["--exercises-only"])).toEqual({
        foods: false,
        exercises: true,
        verifyOnly: false,
      });
      expect(parseCatalogCliArgs(["--verify-only"])).toEqual({
        foods: false,
        exercises: false,
        verifyOnly: true,
      });
    });
  });

  describe("/health vs /ready diagnostics and caching", () => {
    it("keeps /health lightweight while /ready reports unavailable when DB is disconnected", async () => {
      const healthRes = await request(app).get("/health");
      expect(healthRes.status).toBe(200);
      expect(healthRes.body).toEqual({ success: true, status: "ok" });

      const readyRes = await request(app).get("/ready");
      expect(readyRes.status).toBe(503);
      expect(readyRes.body.status).toBe("unavailable");
      expect(readyRes.body.checks.mongodb.connected).toBe(false);
    });

    it("reports degraded 503 when connected with empty catalogs and caches count probes", async () => {
      jest.spyOn(catalogReadinessService, "getMongoReadyState").mockReturnValue(1);
      const foodCountSpy = jest.spyOn(Food, "estimatedDocumentCount").mockResolvedValue(0);
      const exCountSpy = jest.spyOn(Exercise, "estimatedDocumentCount").mockResolvedValue(800);

      const res1 = await request(app).get("/ready");
      expect(res1.status).toBe(503);
      expect(res1.body.status).toBe("degraded");
      expect(res1.body.missingCatalogs).toEqual(["foods"]);
      expect(res1.body.remediation).toContain("seed:all:prod");

      // Cached on repeated rapid polls
      const res2 = await request(app).get("/ready");
      expect(res2.status).toBe(503);
      expect(foodCountSpy).toHaveBeenCalledTimes(1);
      expect(exCountSpy).toHaveBeenCalledTimes(1);
    });

    it("reports 200 ready when connected and both catalogs are populated", async () => {
      jest.spyOn(catalogReadinessService, "getMongoReadyState").mockReturnValue(1);
      jest.spyOn(Food, "estimatedDocumentCount").mockResolvedValue(7857);
      jest.spyOn(Exercise, "estimatedDocumentCount").mockResolvedValue(873);

      const res = await request(app).get("/ready");
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.status).toBe("ready");
      expect(res.body.checks.catalogs.foods).toEqual({
        available: true,
        count: 7857,
        status: "ready",
      });
      expect(res.body.checks.catalogs.exercises).toEqual({
        available: true,
        count: 873,
        status: "ready",
      });
    });
  });

  describe("Nutrition empty-catalog guard prevents wasted Gemini quota", () => {
    it("fails fast with 503 FOOD_CATALOG_UNAVAILABLE in analyzeLog before calling AIProvider", async () => {
      jest.spyOn(catalogReadinessService, "isFoodCatalogAvailable").mockResolvedValue(false);
      const aiSpy = jest.spyOn(AIProvider, "extractFoodFromText");

      await expect(nutritionService.analyzeLog("2 boiled eggs")).rejects.toMatchObject({
        statusCode: 503,
        code: "FOOD_CATALOG_UNAVAILABLE",
      });
      expect(aiSpy).not.toHaveBeenCalled();
    });

    it("fails fast with 503 FOOD_CATALOG_UNAVAILABLE in analyzeMealImage before calling VisionService", async () => {
      jest.spyOn(catalogReadinessService, "isFoodCatalogAvailable").mockResolvedValue(false);
      const visionSpy = jest.spyOn(visionService, "analyze");

      await expect(
        nutritionService.analyzeMealImage("507f1f77bcf86cd799439011", {
          buffer: Buffer.from([0xff, 0xd8, 0xff]),
          format: "jpeg",
          mimeType: "image/jpeg",
          width: 100,
          height: 100,
          size: 3,
        })
      ).rejects.toMatchObject({
        statusCode: 503,
        code: "FOOD_CATALOG_UNAVAILABLE",
      });
      expect(visionSpy).not.toHaveBeenCalled();
    });

    it("fails with actionable 503 instead of misleading 404 in calculateMacros when Food catalog is empty", async () => {
      jest.spyOn(foodRepository, "getFoodByName").mockResolvedValue(null);
      jest.spyOn(catalogReadinessService, "isFoodCatalogAvailable").mockResolvedValue(false);

      await expect(foodService.calculateMacros("Paneer", 100, "g")).rejects.toMatchObject({
        statusCode: 503,
        code: "FOOD_CATALOG_UNAVAILABLE",
      });
    });
  });
});
