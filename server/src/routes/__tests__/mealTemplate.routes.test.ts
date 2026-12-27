import fs from "fs";
import path from "path";
import request from "supertest";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import app from "../../app";
import User from "../../models/User";
import Food from "../../models/Food";
import MealTemplate from "../../models/MealTemplate";
import NutritionEntry from "../../models/NutritionEntry";
import NutritionDayStatus from "../../models/NutritionDayStatus";
import IdempotencyRecord from "../../models/IdempotencyRecord";
import { nutritionRepository } from "../../repositories/nutrition.repository";
import { nutritionDayStatusRepository } from "../../repositories/nutritionDayStatus.repository";
import { buildFoodCatalogFingerprint } from "../../services/food.service";
import { hashContext } from "../../utils/hashContext";
import { env } from "../../config/env";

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

function createDeferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("Meal Templates, Favorites, Recent Meals & Quick Log API (MongoDB Replica Set Integration)", () => {
  const userAId = new mongoose.Types.ObjectId().toString();
  const userBId = new mongoose.Types.ObjectId().toString();
  const tokenA = jwt.sign(
    { id: userAId, email: "meal-a@example.com" },
    env.jwtSecret,
    { expiresIn: "1h", algorithm: "HS256" }
  );
  const tokenB = jwt.sign(
    { id: userBId, email: "meal-b@example.com" },
    env.jwtSecret,
    { expiresIn: "1h", algorithm: "HS256" }
  );

  let replSet: MongoMemoryReplSet;
  let chickenId: string;
  let riceId: string;
  let curdId: string;
  let eggId: string;
  let deletedFoodId: string;

  beforeAll(async () => {
    const systemBinary = getSystemMongodBinary();
    replSet = await MongoMemoryReplSet.create({
      ...(systemBinary ? { binary: { systemBinary } } : {}),
      replSet: { count: 1, storageEngine: "wiredTiger" },
    });
    const mongoUri = replSet.getUri("bodyforge_test_meal_templates");
    await mongoose.connect(mongoUri);

    // Ensure collections and unique indexes (including IdempotencyRecord { user, key }) exist before transactions.
    await Promise.all([
      User.init(),
      Food.init(),
      MealTemplate.init(),
      NutritionEntry.init(),
      NutritionDayStatus.init(),
      IdempotencyRecord.init(),
    ]);

    await User.insertMany([
      { _id: userAId, name: "User A", email: "meal-a@example.com", password: "HashedPassword123!" },
      { _id: userBId, name: "User B", email: "meal-b@example.com", password: "HashedPassword123!" },
    ]);

    const foods = await Food.insertMany([
      {
        name: "Chicken Breast, raw",
        aliases: ["chicken breast"],
        category: "meat",
        baseQuantity: 100,
        baseUnit: "g",
        calories: 165,
        protein: 31,
        carbs: 0,
        fat: 3.6,
        source: "test-seed",
        servings: [],
      },
      {
        name: "White Rice, cooked",
        aliases: ["rice"],
        category: "grain",
        baseQuantity: 100,
        baseUnit: "g",
        calories: 130,
        protein: 2.7,
        carbs: 28,
        fat: 0.3,
        source: "test-seed",
        servings: [],
      },
      {
        name: "Curd, plain",
        aliases: ["curd", "dahi"],
        category: "dairy",
        baseQuantity: 100,
        baseUnit: "g",
        calories: 61,
        protein: 3.5,
        carbs: 4.7,
        fat: 3.3,
        source: "test-seed",
        servings: [],
      },
      {
        name: "Egg, whole, boiled",
        aliases: ["egg", "boiled egg"],
        category: "egg",
        baseQuantity: 100,
        baseUnit: "g",
        calories: 155,
        protein: 13,
        carbs: 1.1,
        fat: 11,
        source: "test-seed",
        servings: [{ unit: "piece", quantity: 1, equivalent: 50 }],
      },
      {
        name: "Temp Protein Bar",
        aliases: [],
        category: "snack",
        baseQuantity: 100,
        baseUnit: "g",
        calories: 400,
        protein: 30,
        carbs: 40,
        fat: 12,
        source: "test-seed",
        servings: [],
      },
    ]);

    chickenId = String(foods[0]._id);
    riceId = String(foods[1]._id);
    curdId = String(foods[2]._id);
    eggId = String(foods[3]._id);
    deletedFoodId = String(foods[4]._id);
  }, 60_000);

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
    if (replSet) {
      await replSet.stop();
    }
  }, 30_000);

  it("creates, validates, lists, edits, favorites, quick-logs idempotently, and preserves historical immutability", async () => {
    // 1. Rejects empty template, invalid quantity, and mass-assigned user ID
    const emptyRes = await request(app)
      .post("/api/nutrition/meal-templates")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ name: "Empty", category: "snack", items: [] });
    expect(emptyRes.status).toBe(400);

    const badQtyRes = await request(app)
      .post("/api/nutrition/meal-templates")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({
        name: "Bad Qty",
        items: [{ foodId: chickenId, quantity: -10, unit: "g" }],
      });
    expect(badQtyRes.status).toBe(400);

    const massAssignRes = await request(app)
      .post("/api/nutrition/meal-templates")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({
        name: "Hijack",
        user: userBId,
        items: [{ foodId: chickenId, quantity: 100, unit: "g" }],
      });
    expect(massAssignRes.status).toBe(400);

    // Rejects fractional count-based unit
    const badCountRes = await request(app)
      .post("/api/nutrition/meal-templates")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({
        name: "Half egg",
        items: [{ foodId: eggId, quantity: 1.5, unit: "piece" }],
      });
    expect(badCountRes.status).toBe(400);

    // 2. Creates Post-workout meal template with deterministic live totals
    const createRes = await request(app)
      .post("/api/nutrition/meal-templates")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({
        name: "Post-workout meal",
        category: "post_workout",
        items: [
          { foodId: chickenId, quantity: 200, unit: "g" },
          { foodId: riceId, quantity: 150, unit: "g" },
          { foodId: curdId, quantity: 100, unit: "g" },
        ],
      });

    expect(createRes.status).toBe(201);
    const created = createRes.body.data;
    expect(created.name).toBe("Post-workout meal");
    expect(created.category).toBe("post_workout");
    expect(created.isFavorite).toBe(false);
    expect(created.unavailableCount).toBe(0);
    // 200g chicken: 330/62/0/7, 150g rice: 195/4/42/0, 100g curd: 61/4/5/3
    expect(created.totals).toEqual({ calories: 586, protein: 70, carbs: 47, fat: 10 });

    // Does not create duplicate catalog food entries
    expect(await Food.countDocuments()).toBe(5);

    // 3. Ownership & authorization checks: User B cannot read, update, favorite, or delete User A's template
    expect(
      (await request(app).get(`/api/nutrition/meal-templates/${created.id}`).set("Authorization", `Bearer ${tokenB}`)).status
    ).toBe(404);
    expect(
      (await request(app).patch(`/api/nutrition/meal-templates/${created.id}`).set("Authorization", `Bearer ${tokenB}`).send({ name: "Stolen" })).status
    ).toBe(404);
    expect(
      (await request(app).patch(`/api/nutrition/meal-templates/${created.id}/favorite`).set("Authorization", `Bearer ${tokenB}`).send({ isFavorite: true })).status
    ).toBe(404);
    expect(
      (await request(app).delete(`/api/nutrition/meal-templates/${created.id}`).set("Authorization", `Bearer ${tokenB}`)).status
    ).toBe(404);
    expect((await request(app).get("/api/nutrition/meal-templates")).status).toBe(401);

    // 4. Favorite toggle & favoritesOnly filtering
    const favRes = await request(app)
      .patch(`/api/nutrition/meal-templates/${created.id}/favorite`)
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ isFavorite: true });
    expect(favRes.status).toBe(200);
    expect(favRes.body.data.isFavorite).toBe(true);

    const favListA = await request(app)
      .get("/api/nutrition/meal-templates?favoritesOnly=true")
      .set("Authorization", `Bearer ${tokenA}`);
    expect(favListA.status).toBe(200);
    expect(favListA.body.data.templates).toHaveLength(1);

    const favListB = await request(app)
      .get("/api/nutrition/meal-templates?favoritesOnly=true")
      .set("Authorization", `Bearer ${tokenB}`);
    expect(favListB.body.data.templates).toHaveLength(0);

    // 5. Quick log on a confirmed-complete day downgrades completeness to partial & is idempotent on clientRequestId
    await NutritionDayStatus.create({
      user: userAId,
      date: "2026-12-25",
      trackingStatus: "complete",
      confirmedAt: new Date(),
    });

    const quickLogPayload = {
      date: "2026-12-25",
      mealCategory: "post_workout",
      clientRequestId: "quick-log-req-0001",
      items: [
        { foodId: chickenId, quantity: 200, unit: "g" },
        { foodId: riceId, quantity: 150, unit: "g" },
        { foodId: curdId, quantity: 100, unit: "g" },
      ],
    };

    const logRes1 = await request(app)
      .post("/api/nutrition/quick-log")
      .set("Authorization", `Bearer ${tokenA}`)
      .send(quickLogPayload);
    expect(logRes1.status).toBe(201);
    expect(logRes1.body.data.entries).toHaveLength(3);
    expect(logRes1.body.data.totals).toEqual({ calories: 586, protein: 70, carbs: 47, fat: 10 });

    const dayStatusAfter = await NutritionDayStatus.findOne({ user: userAId, date: "2026-12-25" });
    expect(dayStatusAfter?.trackingStatus).toBe("partial");

    // Retry with same clientRequestId -> replays original 200 response with zero duplicate entries
    const logRes2 = await request(app)
      .post("/api/nutrition/quick-log")
      .set("Authorization", `Bearer ${tokenA}`)
      .send(quickLogPayload);
    expect(logRes2.status).toBe(200);
    expect(logRes2.body.data).toEqual(logRes1.body.data);
    expect(await NutritionEntry.countDocuments({ user: userAId, date: "2026-12-25" })).toBe(3);

    // 6. Reused clientRequestId with different payload -> 409 IDEMPOTENCY_KEY_REUSE
    const reuseMismatch = await request(app)
      .post("/api/nutrition/quick-log")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({
        ...quickLogPayload,
        items: [{ foodId: chickenId, quantity: 100, unit: "g" }],
      });
    expect(reuseMismatch.status).toBe(409);

    // 7. Editing template & changing catalog food never overwrites historical logged entries
    const editRes = await request(app)
      .patch(`/api/nutrition/meal-templates/${created.id}`)
      .set("Authorization", `Bearer ${tokenA}`)
      .send({
        name: "Post-workout meal XL",
        items: [{ foodId: chickenId, quantity: 300, unit: "g" }],
      });
    expect(editRes.status).toBe(200);
    expect(editRes.body.data.name).toBe("Post-workout meal XL");
    expect(editRes.body.data.totals.calories).toBe(495);

    await Food.updateOne({ _id: chickenId }, { $set: { calories: 200 } });
    const historicalEntries = await NutritionEntry.find({ user: userAId, date: "2026-12-25" }).sort({ foodName: 1 });
    expect(historicalEntries.find((e) => e.foodName === "Chicken Breast, raw")?.calories).toBe(330);

    // 8. Deleting template does NOT touch historical nutrition entries
    const delRes = await request(app)
      .delete(`/api/nutrition/meal-templates/${created.id}`)
      .set("Authorization", `Bearer ${tokenA}`);
    expect(delRes.status).toBe(200);
    expect(await NutritionEntry.countDocuments({ user: userAId, date: "2026-12-25" })).toBe(3);

    // 9. Recent meals deduplicates identical meals & reports deleted food safely without fabricating zero macros
    const logDupRes = await request(app)
      .post("/api/nutrition/quick-log")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({
        date: "2026-12-24",
        mealCategory: "post_workout",
        items: [
          { foodId: chickenId, quantity: 200, unit: "g" },
          { foodId: riceId, quantity: 150, unit: "g" },
          { foodId: curdId, quantity: 100, unit: "g" },
        ],
      });
    expect(logDupRes.status).toBe(201);

    const tempBarTpl = await request(app)
      .post("/api/nutrition/meal-templates")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({
        name: "Bar Snack",
        category: "snack",
        items: [{ foodId: deletedFoodId, quantity: 50, unit: "g" }],
      });
    expect(tempBarTpl.status).toBe(201);

    await request(app)
      .post("/api/nutrition/quick-log")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({
        date: "2026-12-23",
        mealCategory: "snack",
        items: [{ foodId: deletedFoodId, quantity: 50, unit: "g" }],
      });

    // Delete the food item from the catalog
    await Food.deleteOne({ _id: deletedFoodId });

    const reloadedTpl = await request(app)
      .get(`/api/nutrition/meal-templates/${tempBarTpl.body.data.id}`)
      .set("Authorization", `Bearer ${tokenA}`);
    expect(reloadedTpl.status).toBe(200);
    expect(reloadedTpl.body.data.unavailableCount).toBe(1);
    expect(reloadedTpl.body.data.totals).toBeNull();
    expect(reloadedTpl.body.data.items[0].availability).toBe("unavailable_food");
    expect(reloadedTpl.body.data.items[0].preview).toBeNull();

    // Attempt to quick-log deleted food fails cleanly with 404 without writing 0-kcal logs
    const failLogDeleted = await request(app)
      .post("/api/nutrition/quick-log")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({
        date: "2026-12-25",
        items: [{ foodId: deletedFoodId, quantity: 50, unit: "g" }],
      });
    expect(failLogDeleted.status).toBe(404);

    // Recent meals returns deduplicated distinct meals with immutable logged totals and flags deleted food
    const recentRes = await request(app)
      .get("/api/nutrition/recent-meals?limit=10")
      .set("Authorization", `Bearer ${tokenA}`);
    expect(recentRes.status).toBe(200);
    const recent = recentRes.body.data;
    expect(recent).toHaveLength(2);
    expect(recent[0].date).toBe("2026-12-25"); // Most recent duplicate kept
    expect(recent[0].loggedTotals.calories).toBe(586); // Original immutable snapshot
    expect(recent[1].items[0].availability).toBe("unavailable_food");
    expect(recent[1].loggedTotals.calories).toBe(200); // Original immutable logged calories preserved
  });

  describe("Transaction safety & idempotency ownership fencing", () => {
    let testSeq = 0;

    async function createIsolatedUser(): Promise<{ userId: string; token: string }> {
      testSeq += 1;
      const userId = new mongoose.Types.ObjectId().toString();
      const email = `meal-tx-${testSeq}-${userId.slice(-6)}@example.com`;
      await User.create({
        _id: userId,
        name: `TX User ${testSeq}`,
        email,
        password: "HashedPassword123!",
      });
      const token = jwt.sign({ id: userId, email }, env.jwtSecret, {
        expiresIn: "1h",
        algorithm: "HS256",
      });
      return { userId, token };
    }

    beforeEach(async () => {
      await Promise.all([
        NutritionEntry.deleteMany({}),
        NutritionDayStatus.deleteMany({}),
        IdempotencyRecord.deleteMany({}),
      ]);
    });

    it("rolls back inserted nutrition entries when day status downgrade fails", async () => {
      const { userId, token } = await createIsolatedUser();
      const date = "2026-12-20";
      const clientRequestId = "tx-rollback-day-status-001";
      await NutritionDayStatus.create({
        user: userId,
        date,
        trackingStatus: "complete",
        confirmedAt: new Date(),
      });

      const originalStartSession = mongoose.startSession.bind(mongoose);
      const endSessionSpies: jest.SpyInstance[] = [];
      jest.spyOn(mongoose, "startSession").mockImplementation(async (...args) => {
        const session = await originalStartSession(...args);
        endSessionSpies.push(jest.spyOn(session, "endSession"));
        return session;
      });

      jest
        .spyOn(nutritionDayStatusRepository, "downgradeCompleteToPartial")
        .mockRejectedValueOnce(new Error("Simulated day-status downgrade failure"));

      const payload = {
        date,
        mealCategory: "lunch",
        clientRequestId,
        items: [
          { foodId: riceId, quantity: 150, unit: "g" },
          { foodId: curdId, quantity: 100, unit: "g" },
        ],
      };

      const failRes = await request(app)
        .post("/api/nutrition/quick-log")
        .set("Authorization", `Bearer ${token}`)
        .send(payload);

      expect(failRes.status).toBe(500);
      expect(await NutritionEntry.countDocuments({ user: userId, date })).toBe(0);
      expect((await NutritionDayStatus.findOne({ user: userId, date }))?.trackingStatus).toBe(
        "complete"
      );
      expect(
        await IdempotencyRecord.countDocuments({
          user: userId,
          key: `meal-log:${clientRequestId}`,
        })
      ).toBe(0);
      expect(endSessionSpies).toHaveLength(1);
      expect(endSessionSpies[0]).toHaveBeenCalledTimes(1);

      // Retry succeeds cleanly after transient failure releases the lease.
      const retryRes = await request(app)
        .post("/api/nutrition/quick-log")
        .set("Authorization", `Bearer ${token}`)
        .send(payload);
      expect(retryRes.status).toBe(201);
      expect(await NutritionEntry.countDocuments({ user: userId, date })).toBe(2);
      expect((await NutritionDayStatus.findOne({ user: userId, date }))?.trackingStatus).toBe(
        "partial"
      );
      expect(endSessionSpies).toHaveLength(2);
      expect(endSessionSpies[1]).toHaveBeenCalledTimes(1);
    });

    it("rolls back all transaction writes when idempotency completion fails", async () => {
      const { userId, token } = await createIsolatedUser();
      const date = "2026-12-21";
      const clientRequestId = "tx-rollback-idempotency-001";
      await NutritionDayStatus.create({
        user: userId,
        date,
        trackingStatus: "complete",
        confirmedAt: new Date(),
      });

      jest
        .spyOn(IdempotencyRecord, "updateOne")
        .mockRejectedValueOnce(new Error("Simulated idempotency completion failure"));

      const res = await request(app)
        .post("/api/nutrition/quick-log")
        .set("Authorization", `Bearer ${token}`)
        .send({
          date,
          mealCategory: "dinner",
          clientRequestId,
          items: [
            { foodId: chickenId, quantity: 100, unit: "g" },
            { foodId: riceId, quantity: 100, unit: "g" },
          ],
        });

      expect(res.status).toBe(500);
      expect(await NutritionEntry.countDocuments({ user: userId, date })).toBe(0);
      expect((await NutritionDayStatus.findOne({ user: userId, date }))?.trackingStatus).toBe(
        "complete"
      );
      expect(
        await IdempotencyRecord.countDocuments({
          user: userId,
          key: `meal-log:${clientRequestId}`,
        })
      ).toBe(0);
    });

    it("prevents duplicate entries for two concurrent identical requests", async () => {
      const { userId, token } = await createIsolatedUser();
      const date = "2026-12-19";
      const clientRequestId = "concurrent-identical-001";
      const payload = {
        date,
        mealCategory: "lunch",
        clientRequestId,
        items: [
          { foodId: riceId, quantity: 150, unit: "g" },
          { foodId: curdId, quantity: 100, unit: "g" },
        ],
      };

      const [res1, res2] = await Promise.all([
        request(app)
          .post("/api/nutrition/quick-log")
          .set("Authorization", `Bearer ${token}`)
          .send(payload),
        request(app)
          .post("/api/nutrition/quick-log")
          .set("Authorization", `Bearer ${token}`)
          .send(payload),
      ]);

      const statuses = [res1.status, res2.status].sort((a, b) => a - b);
      expect(statuses).toContain(201);
      const otherStatus = statuses[0] === 201 ? statuses[1] : statuses[0];
      expect([200, 409]).toContain(otherStatus);

      const entries = await NutritionEntry.find({ user: userId, date });
      expect(entries).toHaveLength(2);
      const mealGroupIds = new Set(entries.map((e) => e.mealGroupId));
      expect(mealGroupIds.size).toBe(1);

      const record = await IdempotencyRecord.findOne({
        user: userId,
        key: `meal-log:${clientRequestId}`,
      });
      expect(record?.status).toBe("completed");
      expect(record?.ownerToken).toBeTruthy();
      expect(record?.lockedUntil).toBeNull();

      // Sequential retry returns exact same canonical payload.
      const replayRes = await request(app)
        .post("/api/nutrition/quick-log")
        .set("Authorization", `Bearer ${token}`)
        .send(payload);
      expect(replayRes.status).toBe(200);
      expect(replayRes.body.data.mealGroupId).toBe(entries[0].mealGroupId);
    });

    it("ensures two concurrent requests with same key and different payloads cannot both succeed", async () => {
      const { userId, token } = await createIsolatedUser();
      const date = "2026-12-18";
      const clientRequestId = "concurrent-mismatch-001";

      const payload1 = {
        date,
        mealCategory: "lunch",
        clientRequestId,
        items: [{ foodId: riceId, quantity: 200, unit: "g" }],
      };
      const payload2 = {
        date,
        mealCategory: "lunch",
        clientRequestId,
        items: [{ foodId: riceId, quantity: 100, unit: "g" }],
      };

      const [res1, res2] = await Promise.all([
        request(app)
          .post("/api/nutrition/quick-log")
          .set("Authorization", `Bearer ${token}`)
          .send(payload1),
        request(app)
          .post("/api/nutrition/quick-log")
          .set("Authorization", `Bearer ${token}`)
          .send(payload2),
      ]);

      const statuses = [res1.status, res2.status].sort((a, b) => a - b);
      expect(statuses).toEqual([201, 409]);

      const conflictRes = res1.status === 409 ? res1 : res2;
      const successRes = res1.status === 201 ? res1 : res2;
      expect(conflictRes.body.message).toMatch(/different meal request/i);

      const entries = await NutritionEntry.find({ user: userId, date });
      expect(entries).toHaveLength(1);
      expect(entries[0].quantity).toBe(successRes.body.data.entries[0].quantity);
    });

    it("reclaims expired matching lock with a new ownerToken, preserves 7-day retention, and rejects expired hash mismatch", async () => {
      const { userId, token } = await createIsolatedUser();
      const date = "2026-12-17";
      const clientRequestId = "expired-reclaim-001";
      const payload = {
        date,
        mealCategory: "snack",
        clientRequestId,
        items: [{ foodId: curdId, quantity: 100, unit: "g" }],
      };
      const requestHash = hashContext({
        date: payload.date,
        mealCategory: payload.mealCategory,
        items: payload.items.map((item) => ({
          foodId: item.foodId,
          foodName: null,
          quantity: item.quantity,
          unit: item.unit,
          catalogSnapshot: null,
        })),
      });

      const staleOwnerToken = "stale-owner-token-0001";
      await IdempotencyRecord.create({
        user: userId,
        key: `meal-log:${clientRequestId}`,
        requestHash,
        ownerToken: staleOwnerToken,
        status: "in_progress",
        lockedUntil: new Date(Date.now() - 60_000),
        expiresAt: new Date(Date.now() + 60_000),
      });

      // Different payload against an expired in-progress lock must still be rejected without reclaiming.
      const mismatchRes = await request(app)
        .post("/api/nutrition/quick-log")
        .set("Authorization", `Bearer ${token}`)
        .send({
          ...payload,
          items: [{ foodId: curdId, quantity: 250, unit: "g" }],
        });
      expect(mismatchRes.status).toBe(409);
      const afterMismatch = await IdempotencyRecord.findOne({
        user: userId,
        key: `meal-log:${clientRequestId}`,
      });
      expect(afterMismatch?.ownerToken).toBe(staleOwnerToken);
      expect(afterMismatch?.status).toBe("in_progress");

      const beforeMs = Date.now();
      const reclaimRes = await request(app)
        .post("/api/nutrition/quick-log")
        .set("Authorization", `Bearer ${token}`)
        .send(payload);
      expect(reclaimRes.status).toBe(201);

      const reclaimed = await IdempotencyRecord.findOne({
        user: userId,
        key: `meal-log:${clientRequestId}`,
      });
      expect(reclaimed?.status).toBe("completed");
      expect(reclaimed?.ownerToken).toBeTruthy();
      expect(reclaimed?.ownerToken).not.toBe(staleOwnerToken);
      expect(reclaimed?.lockedUntil).toBeNull();

      const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
      const retentionMs = (reclaimed?.expiresAt.getTime() ?? 0) - beforeMs;
      expect(retentionMs).toBeGreaterThan(sevenDaysMs - 60_000);
      expect(retentionMs).toBeLessThan(sevenDaysMs + 60_000);

      // Legacy expired lock with no ownerToken field can also be reclaimed cleanly.
      const legacyClientRequestId = "expired-legacy-reclaim-001";
      const legacyPayload = {
        date: "2026-12-16",
        mealCategory: "snack",
        clientRequestId: legacyClientRequestId,
        items: [{ foodId: curdId, quantity: 50, unit: "g" }],
      };
      await IdempotencyRecord.create({
        user: userId,
        key: `meal-log:${legacyClientRequestId}`,
        requestHash: hashContext({
          date: legacyPayload.date,
          mealCategory: legacyPayload.mealCategory,
          items: legacyPayload.items.map((item) => ({
            foodId: item.foodId,
            foodName: null,
            quantity: item.quantity,
            unit: item.unit,
            catalogSnapshot: null,
          })),
        }),
        status: "in_progress",
        lockedUntil: new Date(Date.now() - 60_000),
        expiresAt: new Date(Date.now() + 60_000),
      });
      const legacyRes = await request(app)
        .post("/api/nutrition/quick-log")
        .set("Authorization", `Bearer ${token}`)
        .send(legacyPayload);
      expect(legacyRes.status).toBe(201);
      const legacyRecord = await IdempotencyRecord.findOne({
        user: userId,
        key: `meal-log:${legacyClientRequestId}`,
      });
      expect(legacyRecord?.status).toBe("completed");
      expect(legacyRecord?.ownerToken).toBeTruthy();
    });

    it("prevents an old request from completing or rolling back a newer owner after reclaim", async () => {
      const { userId, token } = await createIsolatedUser();
      const date = "2026-12-15";
      const clientRequestId = "stale-owner-complete-fence-001";
      await NutritionDayStatus.create({
        user: userId,
        date,
        trackingStatus: "complete",
        confirmedAt: new Date(),
      });

      const payload = {
        date,
        mealCategory: "lunch",
        clientRequestId,
        items: [
          { foodId: riceId, quantity: 150, unit: "g" },
          { foodId: curdId, quantity: 100, unit: "g" },
        ],
      };

      const req1Paused = createDeferred<void>();
      const releaseReq1 = createDeferred<void>();
      const originalDowngrade = nutritionDayStatusRepository.downgradeCompleteToPartial.bind(
        nutritionDayStatusRepository
      );
      let callCount = 0;

      jest
        .spyOn(nutritionDayStatusRepository, "downgradeCompleteToPartial")
        .mockImplementation(async (...args) => {
          callCount += 1;
          if (callCount === 1) {
            req1Paused.resolve();
            await releaseReq1.promise;
          }
          return originalDowngrade(...args);
        });

      const req1Promise = request(app)
        .post("/api/nutrition/quick-log")
        .set("Authorization", `Bearer ${token}`)
        .send(payload)
        .then((res) => res);

      await req1Paused.promise;

      const lease1 = await IdempotencyRecord.findOne({
        user: userId,
        key: `meal-log:${clientRequestId}`,
      });
      expect(lease1?.status).toBe("in_progress");
      const ownerToken1 = lease1?.ownerToken;
      expect(ownerToken1).toBeTruthy();

      // Expire Request 1's lease so Request 2 reclaims ownership deterministically.
      await IdempotencyRecord.updateOne(
        { _id: lease1!._id },
        { $set: { lockedUntil: new Date(Date.now() - 60_000) } }
      );

      const res2 = await request(app)
        .post("/api/nutrition/quick-log")
        .set("Authorization", `Bearer ${token}`)
        .send(payload);
      expect(res2.status).toBe(201);

      const lease2 = await IdempotencyRecord.findOne({
        user: userId,
        key: `meal-log:${clientRequestId}`,
      });
      expect(lease2?.status).toBe("completed");
      expect(lease2?.ownerToken).toBeTruthy();
      expect(lease2?.ownerToken).not.toBe(ownerToken1);

      // Let Request 1 resume: completion update must match 0 docs, roll back Request 1's writes,
      // and leave Request 2's completed record intact.
      releaseReq1.resolve();
      const res1 = await req1Promise;
      expect(res1.status).toBe(409);
      expect(res1.body.message).toMatch(/ownership lost/i);

      const entries = await NutritionEntry.find({ user: userId, date });
      expect(entries).toHaveLength(2);
      expect(entries.every((e) => e.mealGroupId === res2.body.data.mealGroupId)).toBe(true);

      const finalRecord = await IdempotencyRecord.findOne({
        user: userId,
        key: `meal-log:${clientRequestId}`,
      });
      expect(finalRecord?.status).toBe("completed");
      expect(finalRecord?.ownerToken).toBe(lease2?.ownerToken);
    });

    it("prevents an old request's failure cleanup from deleting a newer owner's in_progress record", async () => {
      const { userId, token } = await createIsolatedUser();
      const date = "2026-12-14";
      const clientRequestId = "stale-owner-cleanup-fence-001";
      const payload = {
        date,
        mealCategory: "dinner",
        clientRequestId,
        items: [{ foodId: riceId, quantity: 100, unit: "g" }],
      };

      const req1Paused = createDeferred<void>();
      const releaseReq1Fail = createDeferred<void>();
      const req2InFlight = createDeferred<void>();
      const releaseReq2 = createDeferred<void>();

      const originalCreateMany = nutritionRepository.createMany.bind(nutritionRepository);
      let createCalls = 0;
      jest.spyOn(nutritionRepository, "createMany").mockImplementation(async (...args) => {
        createCalls += 1;
        if (createCalls === 1) {
          req1Paused.resolve();
          await releaseReq1Fail.promise;
          throw new Error("Simulated Request 1 insert failure");
        }
        return originalCreateMany(...args);
      });

      const originalDowngrade = nutritionDayStatusRepository.downgradeCompleteToPartial.bind(
        nutritionDayStatusRepository
      );
      jest
        .spyOn(nutritionDayStatusRepository, "downgradeCompleteToPartial")
        .mockImplementation(async (...args) => {
          req2InFlight.resolve();
          await releaseReq2.promise;
          return originalDowngrade(...args);
        });

      const req1Promise = request(app)
        .post("/api/nutrition/quick-log")
        .set("Authorization", `Bearer ${token}`)
        .send(payload)
        .then((res) => res);

      await req1Paused.promise;
      const lease1 = await IdempotencyRecord.findOne({
        user: userId,
        key: `meal-log:${clientRequestId}`,
      });
      expect(lease1?.ownerToken).toBeTruthy();

      await IdempotencyRecord.updateOne(
        { _id: lease1!._id },
        { $set: { lockedUntil: new Date(Date.now() - 60_000) } }
      );

      const req2Promise = request(app)
        .post("/api/nutrition/quick-log")
        .set("Authorization", `Bearer ${token}`)
        .send(payload)
        .then((res) => res);

      await req2InFlight.promise;
      const lease2 = await IdempotencyRecord.findOne({
        user: userId,
        key: `meal-log:${clientRequestId}`,
      });
      expect(lease2?.status).toBe("in_progress");
      expect(lease2?.ownerToken).toBeTruthy();
      expect(lease2?.ownerToken).not.toBe(lease1?.ownerToken);

      // Fail Request 1 while Request 2 is still in_progress; Request 2's lease must remain untouched.
      releaseReq1Fail.resolve();
      const res1 = await req1Promise;
      expect(res1.status).toBe(500);

      const recordAfterReq1Failure = await IdempotencyRecord.findOne({
        user: userId,
        key: `meal-log:${clientRequestId}`,
      });
      expect(recordAfterReq1Failure?.status).toBe("in_progress");
      expect(recordAfterReq1Failure?.ownerToken).toBe(lease2?.ownerToken);

      // Let Request 2 finish cleanly.
      releaseReq2.resolve();
      const res2 = await req2Promise;
      expect(res2.status).toBe(201);
      expect(await NutritionEntry.countDocuments({ user: userId, date })).toBe(1);
    });

    it("persists atomically inside a transaction even when clientRequestId is omitted", async () => {
      const { userId, token } = await createIsolatedUser();
      const date = "2026-12-13";
      await NutritionDayStatus.create({
        user: userId,
        date,
        trackingStatus: "complete",
        confirmedAt: new Date(),
      });

      jest
        .spyOn(nutritionDayStatusRepository, "downgradeCompleteToPartial")
        .mockRejectedValueOnce(new Error("Simulated failure without idempotency key"));

      const payload = {
        date,
        mealCategory: "breakfast",
        items: [
          { foodId: riceId, quantity: 100, unit: "g" },
          { foodId: curdId, quantity: 100, unit: "g" },
        ],
      };

      const failRes = await request(app)
        .post("/api/nutrition/quick-log")
        .set("Authorization", `Bearer ${token}`)
        .send(payload);
      expect(failRes.status).toBe(500);
      expect(await NutritionEntry.countDocuments({ user: userId, date })).toBe(0);
      expect((await NutritionDayStatus.findOne({ user: userId, date }))?.trackingStatus).toBe(
        "complete"
      );
      expect(await IdempotencyRecord.countDocuments({ user: userId })).toBe(0);

      const okRes = await request(app)
        .post("/api/nutrition/quick-log")
        .set("Authorization", `Bearer ${token}`)
        .send(payload);
      expect(okRes.status).toBe(201);
      expect(await NutritionEntry.countDocuments({ user: userId, date })).toBe(2);
      expect((await NutritionDayStatus.findOne({ user: userId, date }))?.trackingStatus).toBe(
        "partial"
      );
    });

    it("preserves the lease on UnknownTransactionCommitResult and allows retry to replay a committed response", async () => {
      const { userId, token } = await createIsolatedUser();
      const date = "2026-12-12";
      const clientRequestId = "unknown-commit-outcome-001";
      const originalStartSession = mongoose.startSession.bind(mongoose);
      let endSessionSpy: jest.SpyInstance | undefined;

      // Case 1: Uncertain commit while lease is still in_progress must NOT delete the lease.
      jest.spyOn(mongoose, "startSession").mockImplementationOnce(async (...args) => {
        const session = await originalStartSession(...args);
        endSessionSpy = jest.spyOn(session, "endSession");
        jest.spyOn(session, "withTransaction").mockRejectedValueOnce(
          Object.assign(new Error("Simulated uncertain commit"), {
            errorLabels: ["UnknownTransactionCommitResult"],
          })
        );
        return session;
      });

      const payload = {
        date,
        mealCategory: "lunch",
        clientRequestId,
        items: [{ foodId: riceId, quantity: 100, unit: "g" }],
      };
      const res = await request(app)
        .post("/api/nutrition/quick-log")
        .set("Authorization", `Bearer ${token}`)
        .send(payload);

      expect(res.status).toBe(500);
      expect(endSessionSpy).toHaveBeenCalledTimes(1);

      const record = await IdempotencyRecord.findOne({
        user: userId,
        key: `meal-log:${clientRequestId}`,
      });
      expect(record?.status).toBe("in_progress");
      expect(record?.ownerToken).toBeTruthy();

      // Case 2: If the transaction actually committed before UnknownTransactionCommitResult surfaced,
      // the next retry must replay the stored response without duplicating entries.
      const committedClientRequestId = "unknown-commit-committed-002";
      const committedDate = "2026-12-11";
      const committedPayload = {
        date: committedDate,
        mealCategory: "dinner",
        clientRequestId: committedClientRequestId,
        items: [{ foodId: riceId, quantity: 120, unit: "g" }],
      };
      let capturedMealGroupId = "";
      jest.spyOn(mongoose, "startSession").mockImplementationOnce(async (...args) => {
        const session = await originalStartSession(...args);
        const origWithTx = session.withTransaction.bind(session);
        jest.spyOn(session, "withTransaction").mockImplementationOnce(async (fn, options) => {
          await origWithTx(fn, options);
          const created = await NutritionEntry.findOne({ user: userId, date: committedDate });
          capturedMealGroupId = created?.mealGroupId ?? "";
          throw Object.assign(new Error("Simulated commit ack lost"), {
            errorLabels: ["UnknownTransactionCommitResult"],
          });
        });
        return session;
      });

      const lostAckRes = await request(app)
        .post("/api/nutrition/quick-log")
        .set("Authorization", `Bearer ${token}`)
        .send(committedPayload);
      expect(lostAckRes.status).toBe(500);
      expect(capturedMealGroupId).toBeTruthy();

      const replayRes = await request(app)
        .post("/api/nutrition/quick-log")
        .set("Authorization", `Bearer ${token}`)
        .send(committedPayload);
      expect(replayRes.status).toBe(200);
      expect(replayRes.body.data.mealGroupId).toBe(capturedMealGroupId);
      expect(await NutritionEntry.countDocuments({ user: userId, date: committedDate })).toBe(1);
    });

    it("enforces catalog fingerprint validation, collects multiple conflicts atomically, and succeeds with valid snapshots", async () => {
      const { userId, token } = await createIsolatedUser();
      const date = "2026-12-10";
      const riceDoc = await Food.findById(riceId);
      const curdDoc = await Food.findById(curdId);
      expect(riceDoc).not.toBeNull();
      expect(curdDoc).not.toBeNull();

      const validRiceSnapshot = {
        fingerprint: buildFoodCatalogFingerprint(riceDoc!),
        foodName: riceDoc!.name,
        baseQuantity: riceDoc!.baseQuantity,
        baseUnit: riceDoc!.baseUnit,
        calories: riceDoc!.calories,
        protein: riceDoc!.protein,
        carbs: riceDoc!.carbs,
        fat: riceDoc!.fat,
        servings: riceDoc!.servings || [],
      };
      const staleCurdSnapshot = {
        fingerprint: "v1|100|g|99|3.5|4.7|3.3|",
        foodName: curdDoc!.name,
        baseQuantity: curdDoc!.baseQuantity,
        baseUnit: curdDoc!.baseUnit,
        calories: 99,
        protein: 3.5,
        carbs: 4.7,
        fat: 3.3,
        servings: curdDoc!.servings || [],
      };

      // Single fingerprint mismatch -> 409 FOOD_CATALOG_CHANGED, zero entries written, lease released.
      const mismatchRes = await request(app)
        .post("/api/nutrition/quick-log")
        .set("Authorization", `Bearer ${token}`)
        .send({
          date,
          mealCategory: "snack",
          clientRequestId: "ql-fp-mismatch-0001",
          items: [
            { foodId: riceId, quantity: 100, unit: "g", catalogSnapshot: validRiceSnapshot },
            { foodId: curdId, quantity: 100, unit: "g", catalogSnapshot: staleCurdSnapshot },
          ],
        });
      expect(mismatchRes.status).toBe(409);
      expect(mismatchRes.body.code).toBe("FOOD_CATALOG_CHANGED");
      expect(mismatchRes.body.details.conflicts).toHaveLength(1);
      expect(mismatchRes.body.details.conflicts[0].reason).toBe("catalog_changed");
      expect(mismatchRes.body.details.conflicts[0].currentFood.fingerprint).toBe(
        buildFoodCatalogFingerprint(curdDoc!)
      );
      expect(await NutritionEntry.countDocuments({ user: userId, date })).toBe(0);
      expect(
        await IdempotencyRecord.countDocuments({
          user: userId,
          key: "meal-log:ql-fp-mismatch-0001",
        })
      ).toBe(0);

      // Multiple conflicts (catalog_changed + unavailable_food) are collected together atomically.
      const multiConflictRes = await request(app)
        .post("/api/nutrition/quick-log")
        .set("Authorization", `Bearer ${token}`)
        .send({
          date,
          mealCategory: "lunch",
          clientRequestId: "ql-multi-conflict-01",
          items: [
            { foodId: curdId, quantity: 100, unit: "g", catalogSnapshot: staleCurdSnapshot },
            { foodId: deletedFoodId, foodName: "Temp Protein Bar", quantity: 50, unit: "g" },
          ],
        });
      expect(multiConflictRes.status).toBe(404);
      expect(multiConflictRes.body.code).toBe("FOOD_NOT_AVAILABLE");
      expect(multiConflictRes.body.details.conflicts.map((c: { reason: string }) => c.reason)).toEqual([
        "catalog_changed",
        "unavailable_food",
      ]);
      expect(await NutritionEntry.countDocuments({ user: userId, date })).toBe(0);
      expect(
        await IdempotencyRecord.countDocuments({
          user: userId,
          key: "meal-log:ql-multi-conflict-01",
        })
      ).toBe(0);

      // Quick log with valid snapshots succeeds transactionally and replays cleanly.
      const validCurdSnapshot = {
        ...staleCurdSnapshot,
        calories: curdDoc!.calories,
        fingerprint: buildFoodCatalogFingerprint(curdDoc!),
      };
      const okPayload = {
        date,
        mealCategory: "lunch",
        clientRequestId: "ql-fp-valid-000001",
        items: [
          { foodId: riceId, quantity: 150, unit: "g", catalogSnapshot: validRiceSnapshot },
          { foodId: curdId, quantity: 100, unit: "g", catalogSnapshot: validCurdSnapshot },
        ],
      };
      const ok1 = await request(app)
        .post("/api/nutrition/quick-log")
        .set("Authorization", `Bearer ${token}`)
        .send(okPayload);
      expect(ok1.status).toBe(201);
      expect(ok1.body.data.entries).toHaveLength(2);
      const ok2 = await request(app)
        .post("/api/nutrition/quick-log")
        .set("Authorization", `Bearer ${token}`)
        .send(okPayload);
      expect(ok2.status).toBe(200);
      expect(ok2.body.data).toEqual(ok1.body.data);
      expect(await NutritionEntry.countDocuments({ user: userId, date })).toBe(2);
    });
  });
});
