import fs from "fs";
import path from "path";
import request from "supertest";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import app from "../../app";
import { env } from "../../config/env";
import Food from "../../models/Food";
import NutritionEntry from "../../models/NutritionEntry";
import NutritionDayStatus from "../../models/NutritionDayStatus";
import User from "../../models/User";
import { nutritionDayStatusRepository } from "../../repositories/nutritionDayStatus.repository";

function getSystemMongodBinary(): string | undefined {
  if (process.env.MONGOMS_SYSTEM_BINARY) {
    return process.env.MONGOMS_SYSTEM_BINARY;
  }
  if (process.platform === "win32") {
    const baseDir = path.join(
      process.env.ProgramFiles ?? "C:\\Program Files",
      "MongoDB",
      "Server"
    );
    if (fs.existsSync(baseDir)) {
      const versions = fs.readdirSync(baseDir).sort().reverse();
      for (const version of versions) {
        const candidate = path.join(baseDir, version, "bin", "mongod.exe");
        if (fs.existsSync(candidate)) {
          return candidate;
        }
      }
    }
  }
  return undefined;
}

describe("Nutrition Day Status Mutation Invalidation Integration Tests", () => {
  const userIdA = new mongoose.Types.ObjectId().toString();
  const userIdB = new mongoose.Types.ObjectId().toString();

  const tokenA = jwt.sign({ id: userIdA, email: "nutri-a@test.com" }, env.jwtSecret, {
    expiresIn: "1h",
  });
  const tokenB = jwt.sign({ id: userIdB, email: "nutri-b@test.com" }, env.jwtSecret, {
    expiresIn: "1h",
  });

  const targetDate = "2026-12-10";
  const otherDate = "2026-12-11";
  let replSet: MongoMemoryReplSet;

  beforeAll(async () => {
    const systemBinary = getSystemMongodBinary();
    replSet = await MongoMemoryReplSet.create({
      ...(systemBinary ? { binary: { systemBinary } } : {}),
      replSet: { count: 1, storageEngine: "wiredTiger" },
    });
    const mongoUri = replSet.getUri("bodyforge_test_nutrition_status");
    await mongoose.connect(mongoUri);
    await Promise.all([
      User.init(),
      Food.init(),
      NutritionEntry.init(),
      NutritionDayStatus.init(),
    ]);

    await User.create([
      {
        _id: new mongoose.Types.ObjectId(userIdA),
        name: "User A",
        email: "nutri-a@test.com",
        password: "hashedpassword",
        timezone: "UTC",
      },
      {
        _id: new mongoose.Types.ObjectId(userIdB),
        name: "User B",
        email: "nutri-b@test.com",
        password: "hashedpassword",
        timezone: "UTC",
      },
    ]);

    await Food.create({
      name: "Oats, rolled, dry",
      aliases: ["oats", "oatmeal"],
      category: "Grains",
      baseQuantity: 100,
      baseUnit: "g",
      calories: 389,
      protein: 16.9,
      carbs: 66.3,
      fat: 6.9,
      source: "test-seed",
      servings: [{ unit: "g", quantity: 100, equivalent: 100 }],
    });
  });

  afterEach(async () => {
    await Promise.all([
      NutritionEntry.deleteMany({}),
      NutritionDayStatus.deleteMany({}),
    ]);
  }, 60_000);

  afterAll(async () => {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
    if (replSet) {
      await replSet.stop();
    }
  }, 30_000);

  it("downgrades a complete day to partial after adding an entry, preserves macros, and isolates user/date", async () => {
    // Mark userA targetDate and otherDate complete, and userB targetDate complete
    await request(app)
      .put("/api/nutrition/day-status")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ date: targetDate, trackingStatus: "complete" })
      .expect(200);

    await request(app)
      .put("/api/nutrition/day-status")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ date: otherDate, trackingStatus: "complete" })
      .expect(200);

    await request(app)
      .put("/api/nutrition/day-status")
      .set("Authorization", `Bearer ${tokenB}`)
      .send({ date: targetDate, trackingStatus: "complete" })
      .expect(200);

    // User A logs a meal on targetDate
    const addRes = await request(app)
      .post("/api/nutrition")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({
        date: targetDate,
        foodName: "Oats, rolled, dry",
        quantity: 100,
        unit: "g",
      })
      .expect(201);

    expect(addRes.body.data.calories).toBeCloseTo(389, 1);

    // targetDate for userA must now be partial with confirmedAt cleared
    const statusDocA = await NutritionDayStatus.findOne({ user: userIdA, date: targetDate });
    expect(statusDocA?.trackingStatus).toBe("partial");
    expect(statusDocA?.confirmedAt).toBeNull();

    // User A summary and today-overview immediately reflect partial
    const summaryA = await request(app)
      .get(`/api/nutrition/summary?date=${targetDate}`)
      .set("Authorization", `Bearer ${tokenA}`)
      .expect(200);

    expect(summaryA.body.data.trackingStatus).toBe("partial");
    expect(summaryA.body.data.isDayComplete).toBe(false);
    expect(summaryA.body.data.totalCalories).toBeCloseTo(389, 1);

    const overviewA = await request(app)
      .get(`/api/nutrition/today-overview?date=${targetDate}`)
      .set("Authorization", `Bearer ${tokenA}`)
      .expect(200);

    expect(overviewA.body.data.trackingStatus).toBe("partial");
    expect(overviewA.body.data.isDayComplete).toBe(false);

    // Other date for userA and same date for userB remain complete
    const statusOtherA = await NutritionDayStatus.findOne({ user: userIdA, date: otherDate });
    const statusB = await NutritionDayStatus.findOne({ user: userIdB, date: targetDate });
    expect(statusOtherA?.trackingStatus).toBe("complete");
    expect(statusB?.trackingStatus).toBe("complete");
  });

  it("downgrades a complete day to partial after editing an entry (same date and cross-date move)", async () => {
    const createRes = await request(app)
      .post("/api/nutrition")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({
        date: targetDate,
        foodName: "Oats, rolled, dry",
        quantity: 50,
        unit: "g",
      })
      .expect(201);

    const entryId = createRes.body.data._id;

    // Mark both targetDate and otherDate complete
    await request(app)
      .put("/api/nutrition/day-status")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ date: targetDate, trackingStatus: "complete" })
      .expect(200);

    await request(app)
      .put("/api/nutrition/day-status")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ date: otherDate, trackingStatus: "complete" })
      .expect(200);

    // Update entry quantity on same date
    const patchSameDate = await request(app)
      .patch(`/api/nutrition/${entryId}`)
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ quantity: 80 })
      .expect(200);

    expect(patchSameDate.body.data.calories).toBe(Math.round(389 * 0.8));

    const statusAfterSameEdit = await NutritionDayStatus.findOne({ user: userIdA, date: targetDate });
    expect(statusAfterSameEdit?.trackingStatus).toBe("partial");
    expect(statusAfterSameEdit?.confirmedAt).toBeNull();

    // User explicitly confirms targetDate again, then moves entry to otherDate
    await request(app)
      .put("/api/nutrition/day-status")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ date: targetDate, trackingStatus: "complete" })
      .expect(200);

    await request(app)
      .patch(`/api/nutrition/${entryId}`)
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ date: otherDate })
      .expect(200);

    const statusTargetAfterMove = await NutritionDayStatus.findOne({ user: userIdA, date: targetDate });
    const statusOtherAfterMove = await NutritionDayStatus.findOne({ user: userIdA, date: otherDate });
    expect(statusTargetAfterMove?.trackingStatus).toBe("partial");
    expect(statusOtherAfterMove?.trackingStatus).toBe("partial");
  });

  it("downgrades a complete day to partial after deleting an entry", async () => {
    const createRes = await request(app)
      .post("/api/nutrition")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({
        date: targetDate,
        foodName: "Oats, rolled, dry",
        quantity: 100,
        unit: "g",
      })
      .expect(201);

    const entryId = createRes.body.data._id;

    await request(app)
      .put("/api/nutrition/day-status")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ date: targetDate, trackingStatus: "complete" })
      .expect(200);

    await request(app)
      .delete(`/api/nutrition/${entryId}`)
      .set("Authorization", `Bearer ${tokenA}`)
      .expect(200);

    const statusAfterDelete = await NutritionDayStatus.findOne({ user: userIdA, date: targetDate });
    expect(statusAfterDelete?.trackingStatus).toBe("partial");
    expect(statusAfterDelete?.confirmedAt).toBeNull();
  });

  it("preserves partial status and never marks unknown days complete or partial on add/edit/delete", async () => {
    // Unknown day: add, update, delete should keep trackingStatus unknown and not create a complete record
    const addUnknown = await request(app)
      .post("/api/nutrition")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({
        date: targetDate,
        foodName: "Oats, rolled, dry",
        quantity: 50,
        unit: "g",
      })
      .expect(201);

    expect(await NutritionDayStatus.findOne({ user: userIdA, date: targetDate })).toBeNull();

    await request(app)
      .patch(`/api/nutrition/${addUnknown.body.data._id}`)
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ quantity: 75 })
      .expect(200);

    expect(await NutritionDayStatus.findOne({ user: userIdA, date: targetDate })).toBeNull();

    await request(app)
      .delete(`/api/nutrition/${addUnknown.body.data._id}`)
      .set("Authorization", `Bearer ${tokenA}`)
      .expect(200);

    const summaryUnknown = await request(app)
      .get(`/api/nutrition/summary?date=${targetDate}`)
      .set("Authorization", `Bearer ${tokenA}`)
      .expect(200);
    expect(summaryUnknown.body.data.trackingStatus).toBe("unknown");
    expect(summaryUnknown.body.data.isDayComplete).toBe(false);

    // Partial day: add, update, delete remain partial
    await request(app)
      .put("/api/nutrition/day-status")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ date: targetDate, trackingStatus: "partial" })
      .expect(200);

    const addPartial = await request(app)
      .post("/api/nutrition")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({
        date: targetDate,
        foodName: "Oats, rolled, dry",
        quantity: 60,
        unit: "g",
      })
      .expect(201);

    await request(app)
      .patch(`/api/nutrition/${addPartial.body.data._id}`)
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ quantity: 90 })
      .expect(200);

    await request(app)
      .delete(`/api/nutrition/${addPartial.body.data._id}`)
      .set("Authorization", `Bearer ${tokenA}`)
      .expect(200);

    const statusDocPartial = await NutritionDayStatus.findOne({ user: userIdA, date: targetDate });
    expect(statusDocPartial?.trackingStatus).toBe("partial");
  });

  it("handles concurrent day-status upserts and concurrent entry mutations safely", async () => {
    const upsertResults = await Promise.all([
      nutritionDayStatusRepository.upsertByUserAndDate(userIdA, targetDate, "complete"),
      nutritionDayStatusRepository.upsertByUserAndDate(userIdA, targetDate, "complete"),
    ]);

    expect(upsertResults).toHaveLength(2);
    expect(upsertResults.every((doc) => doc.trackingStatus === "complete")).toBe(true);

    // Concurrent add + downgrade triggers
    await Promise.all([
      request(app)
        .post("/api/nutrition")
        .set("Authorization", `Bearer ${tokenA}`)
        .send({ date: targetDate, foodName: "Oats, rolled, dry", quantity: 40, unit: "g" })
        .expect(201),
      request(app)
        .post("/api/nutrition")
        .set("Authorization", `Bearer ${tokenA}`)
        .send({ date: targetDate, foodName: "Oats, rolled, dry", quantity: 60, unit: "g" })
        .expect(201),
    ]);

    const statusAfterConcurrentAdds = await NutritionDayStatus.findOne({
      user: userIdA,
      date: targetDate,
    });
    expect(statusAfterConcurrentAdds?.trackingStatus).toBe("partial");
  });
});
