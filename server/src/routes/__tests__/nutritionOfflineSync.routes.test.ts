import fs from "fs";
import path from "path";
import request from "supertest";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import app from "../../app";
import User from "../../models/User";
import Food from "../../models/Food";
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

describe("Offline-First Nutrition Sync & Idempotency API (MongoDB Replica Set Integration)", () => {
  const userAId = new mongoose.Types.ObjectId().toString();
  const userBId = new mongoose.Types.ObjectId().toString();
  const tokenA = jwt.sign(
    { id: userAId, email: "offline-a@example.com" },
    env.jwtSecret,
    { expiresIn: "1h", algorithm: "HS256" }
  );
  const tokenB = jwt.sign(
    { id: userBId, email: "offline-b@example.com" },
    env.jwtSecret,
    { expiresIn: "1h", algorithm: "HS256" }
  );

  let replSet: MongoMemoryReplSet;
  let chickenDoc: any;
  let riceDoc: any;
  let deletedFoodId: string;
  let testSeq = 0;

  async function createIsolatedUser(): Promise<{ userId: string; token: string }> {
    testSeq += 1;
    const userId = new mongoose.Types.ObjectId().toString();
    const email = `offline-tx-${testSeq}-${userId.slice(-6)}@example.com`;
    await User.create({
      _id: userId,
      name: `Offline TX ${testSeq}`,
      email,
      password: "HashedPassword123!",
    });
    const token = jwt.sign({ id: userId, email }, env.jwtSecret, {
      expiresIn: "1h",
      algorithm: "HS256",
    });
    return { userId, token };
  }

  beforeAll(async () => {
    const systemBinary = getSystemMongodBinary();
    replSet = await MongoMemoryReplSet.create({
      ...(systemBinary ? { binary: { systemBinary } } : {}),
      replSet: { count: 1, storageEngine: "wiredTiger" },
    });
    const mongoUri = replSet.getUri("bodyforge_test_offline_nutrition");
    await mongoose.connect(mongoUri);

    await Promise.all([
      User.init(),
      Food.init(),
      NutritionEntry.init(),
      NutritionDayStatus.init(),
      IdempotencyRecord.init(),
    ]);

    await User.insertMany([
      { _id: userAId, name: "Offline A", email: "offline-a@example.com", password: "HashedPassword123!" },
      { _id: userBId, name: "Offline B", email: "offline-b@example.com", password: "HashedPassword123!" },
    ]);

    const foods = await Food.insertMany([
      {
        name: "Chicken Breast Sync",
        aliases: ["chicken sync"],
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
        name: "White Rice Sync",
        aliases: ["rice sync"],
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
        name: "Temporary Bar Sync",
        aliases: [],
        category: "snack",
        baseQuantity: 100,
        baseUnit: "g",
        calories: 350,
        protein: 20,
        carbs: 40,
        fat: 10,
        source: "test-seed",
        servings: [],
      },
    ]);

    chickenDoc = foods[0];
    riceDoc = foods[1];
    deletedFoodId = String(foods[2]._id);
    await Food.deleteOne({ _id: deletedFoodId });
  }, 60_000);

  beforeEach(async () => {
    await Promise.all([
      NutritionEntry.deleteMany({}),
      NutritionDayStatus.deleteMany({}),
      IdempotencyRecord.deleteMany({}),
    ]);
  });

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

  function makeSnapshot(food: any) {
    return {
      fingerprint: buildFoodCatalogFingerprint(food),
      foodName: food.name,
      baseQuantity: food.baseQuantity,
      baseUnit: food.baseUnit,
      calories: food.calories,
      protein: food.protein,
      carbs: food.carbs,
      fat: food.fat,
      servings: food.servings || [],
    };
  }

  function makeEntryHashPayload(payload: {
    date: string;
    foodId?: string | null;
    foodName: string;
    quantity: number;
    unit: string;
    mealCategory?: string | null;
    catalogSnapshot?: unknown;
  }) {
    return {
      date: payload.date,
      foodId: payload.foodId ?? null,
      foodName: payload.foodName,
      quantity: payload.quantity,
      unit: payload.unit,
      mealCategory: payload.mealCategory ?? null,
      catalogSnapshot: payload.catalogSnapshot ?? null,
    };
  }

  it("replays identical single-entry POST requests without duplicates and ignores spoofed macros", async () => {
    await NutritionDayStatus.create({
      user: userAId,
      date: "2026-12-20",
      trackingStatus: "complete",
    });

    const payload = {
      date: "2026-12-20",
      foodId: String(chickenDoc._id),
      foodName: chickenDoc.name,
      quantity: 200,
      unit: "g",
      mealCategory: "post_workout",
      clientRequestId: "sync-single-0001",
      catalogSnapshot: makeSnapshot(chickenDoc),
      calories: 9999,
      protein: 999,
    };

    const first = await request(app)
      .post("/api/nutrition")
      .set("Authorization", `Bearer ${tokenA}`)
      .send(payload);

    expect(first.status).toBe(201);
    expect(first.body.data.calories).toBe(330);
    expect(first.body.data.protein).toBe(62);
    expect(first.body.data.date).toBe("2026-12-20");
    expect(first.body.data.mealCategory).toBe("post_workout");

    const dayStatus = await NutritionDayStatus.findOne({ user: userAId, date: "2026-12-20" });
    expect(dayStatus?.trackingStatus).toBe("partial");

    const replay = await request(app)
      .post("/api/nutrition")
      .set("Authorization", `Bearer ${tokenA}`)
      .send(payload);

    expect(replay.status).toBe(200);
    expect(replay.body.data).toEqual(first.body.data);
    expect(await NutritionEntry.countDocuments({ user: userAId })).toBe(1);
  });

  it("supports Idempotency-Key header and isolates keys per authenticated user", async () => {
    const body = {
      date: "2026-12-21",
      foodId: String(riceDoc._id),
      foodName: riceDoc.name,
      quantity: 100,
      unit: "g",
    };

    const a1 = await request(app)
      .post("/api/nutrition")
      .set("Authorization", `Bearer ${tokenA}`)
      .set("Idempotency-Key", "shared-hdr-key-0001")
      .send(body);
    expect(a1.status).toBe(201);

    const a2 = await request(app)
      .post("/api/nutrition")
      .set("Authorization", `Bearer ${tokenA}`)
      .set("Idempotency-Key", "shared-hdr-key-0001")
      .send(body);
    expect(a2.status).toBe(200);
    expect(String(a2.body.data._id)).toBe(String(a1.body.data._id));

    const b1 = await request(app)
      .post("/api/nutrition")
      .set("Authorization", `Bearer ${tokenB}`)
      .set("Idempotency-Key", "shared-hdr-key-0001")
      .send(body);
    expect(b1.status).toBe(201);
    expect(String(b1.body.data._id)).not.toBe(String(a1.body.data._id));
  });

  it("rejects reused clientRequestId with different payload (409 IDEMPOTENCY_KEY_REUSE)", async () => {
    const first = await request(app)
      .post("/api/nutrition")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({
        date: "2026-12-21",
        foodId: String(chickenDoc._id),
        foodName: chickenDoc.name,
        quantity: 100,
        unit: "g",
        clientRequestId: "reuse-key-check-001",
      });
    expect(first.status).toBe(201);

    const second = await request(app)
      .post("/api/nutrition")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({
        date: "2026-12-21",
        foodId: String(chickenDoc._id),
        foodName: chickenDoc.name,
        quantity: 250,
        unit: "g",
        clientRequestId: "reuse-key-check-001",
      });
    expect(second.status).toBe(409);
    expect(second.body.code).toBe("IDEMPOTENCY_KEY_REUSE");
  });

  it("verifies requestHash BEFORE reclaiming expired leases, reclaims matching expired leases with a new ownerToken, and blocks active leases", async () => {
    const matchingPayload = {
      date: "2026-12-21",
      foodId: String(chickenDoc._id),
      foodName: chickenDoc.name,
      quantity: 100,
      unit: "g",
      clientRequestId: "lease-active-001",
    };
    const matchingHash = hashContext(makeEntryHashPayload(matchingPayload));

    await IdempotencyRecord.create({
      user: userAId,
      key: "nutrition-entry:lease-active-001",
      requestHash: matchingHash,
      ownerToken: "active-owner-token",
      status: "in_progress",
      lockedUntil: new Date(Date.now() + 60_000),
      expiresAt: new Date(Date.now() + 3600_000),
    });

    const activeRes = await request(app)
      .post("/api/nutrition")
      .set("Authorization", `Bearer ${tokenA}`)
      .send(matchingPayload);
    expect(activeRes.status).toBe(409);
    expect(activeRes.body.code).toBe("IDEMPOTENCY_REQUEST_IN_PROGRESS");

    // Expired lease with DIFFERENT hash must reject with 409 IDEMPOTENCY_KEY_REUSE and NOT reclaim.
    const expiredMismatchId = "lease-stale-mismatch-01";
    const expiredPayload = {
      date: "2026-12-21",
      foodId: String(chickenDoc._id),
      foodName: chickenDoc.name,
      quantity: 100,
      unit: "g",
      clientRequestId: expiredMismatchId,
    };
    await IdempotencyRecord.create({
      user: userAId,
      key: `nutrition-entry:${expiredMismatchId}`,
      requestHash: "different-hash-value",
      ownerToken: "stale-owner-preserved",
      status: "in_progress",
      lockedUntil: new Date(Date.now() - 5_000),
      expiresAt: new Date(Date.now() + 3600_000),
    });

    const mismatchRes = await request(app)
      .post("/api/nutrition")
      .set("Authorization", `Bearer ${tokenA}`)
      .send(expiredPayload);
    expect(mismatchRes.status).toBe(409);
    expect(mismatchRes.body.code).toBe("IDEMPOTENCY_KEY_REUSE");
    const preserved = await IdempotencyRecord.findOne({
      user: userAId,
      key: `nutrition-entry:${expiredMismatchId}`,
    });
    expect(preserved?.ownerToken).toBe("stale-owner-preserved");
    expect(preserved?.status).toBe("in_progress");

    // Expired lease with MATCHING hash is reclaimed with a brand-new ownerToken.
    const expiredMatchId = "lease-stale-match-001";
    const matchPayload = { ...expiredPayload, clientRequestId: expiredMatchId };
    await IdempotencyRecord.create({
      user: userAId,
      key: `nutrition-entry:${expiredMatchId}`,
      requestHash: hashContext(makeEntryHashPayload(matchPayload)),
      ownerToken: "old-expired-token",
      status: "in_progress",
      lockedUntil: new Date(Date.now() - 5_000),
      expiresAt: new Date(Date.now() + 3600_000),
    });

    const staleRes = await request(app)
      .post("/api/nutrition")
      .set("Authorization", `Bearer ${tokenA}`)
      .send(matchPayload);
    expect(staleRes.status).toBe(201);
    const reclaimed = await IdempotencyRecord.findOne({
      user: userAId,
      key: `nutrition-entry:${expiredMatchId}`,
    });
    expect(reclaimed?.status).toBe("completed");
    expect(reclaimed?.ownerToken).toBeTruthy();
    expect(reclaimed?.ownerToken).not.toBe("old-expired-token");
    expect(reclaimed?.lockedUntil).toBeNull();
  });

  it("returns structured conflicts for deleted food, incompatible unit, and changed catalog nutrition", async () => {
    const missingRes = await request(app)
      .post("/api/nutrition")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({
        date: "2026-12-22",
        foodId: deletedFoodId,
        foodName: "Temporary Bar Sync",
        quantity: 100,
        unit: "g",
        clientRequestId: "conflict-missing-001",
      });
    expect(missingRes.status).toBe(404);
    expect(missingRes.body.code).toBe("FOOD_NOT_AVAILABLE");
    expect(missingRes.body.details.conflicts).toHaveLength(1);
    expect(missingRes.body.details.conflicts[0].reason).toBe("unavailable_food");

    const missingLease = await IdempotencyRecord.findOne({
      user: userAId,
      key: "nutrition-entry:conflict-missing-001",
    });
    expect(missingLease).toBeNull();

    const unitRes = await request(app)
      .post("/api/nutrition")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({
        date: "2026-12-22",
        foodId: String(chickenDoc._id),
        foodName: chickenDoc.name,
        quantity: 2,
        unit: "cup",
        clientRequestId: "conflict-unit-0001",
      });
    expect(unitRes.status).toBe(400);
    expect(unitRes.body.details.conflicts[0].reason).toBe("incompatible_unit");

    const staleSnapshot = {
      ...makeSnapshot(chickenDoc),
      calories: 150,
      fingerprint: "v1|100|g|150|31|0|3.6|",
    };
    const changedRes = await request(app)
      .post("/api/nutrition")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({
        date: "2026-12-22",
        foodId: String(chickenDoc._id),
        foodName: chickenDoc.name,
        quantity: 100,
        unit: "g",
        clientRequestId: "conflict-changed-001",
        catalogSnapshot: staleSnapshot,
      });
    expect(changedRes.status).toBe(409);
    expect(changedRes.body.code).toBe("FOOD_CATALOG_CHANGED");
    expect(changedRes.body.details.conflicts[0].reason).toBe("catalog_changed");
    expect(changedRes.body.details.conflicts[0].currentFood.fingerprint).toBe(
      buildFoodCatalogFingerprint(chickenDoc)
    );
    expect(changedRes.body.details.conflicts[0].expectedSnapshot.calories).toBe(150);
  });

  it("rolls back single-entry writes and releases lease when day-status downgrade or idempotency completion fails", async () => {
    const { userId, token } = await createIsolatedUser();
    const date = "2026-12-24";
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
      .mockRejectedValueOnce(new Error("Simulated single-entry day-status failure"));

    const payload = {
      date,
      foodId: String(riceDoc._id),
      foodName: riceDoc.name,
      quantity: 150,
      unit: "g",
      clientRequestId: "single-tx-rollback-01",
    };

    const fail1 = await request(app)
      .post("/api/nutrition")
      .set("Authorization", `Bearer ${token}`)
      .send(payload);
    expect(fail1.status).toBe(500);
    expect(await NutritionEntry.countDocuments({ user: userId, date })).toBe(0);
    expect((await NutritionDayStatus.findOne({ user: userId, date }))?.trackingStatus).toBe(
      "complete"
    );
    expect(
      await IdempotencyRecord.countDocuments({
        user: userId,
        key: "nutrition-entry:single-tx-rollback-01",
      })
    ).toBe(0);
    expect(endSessionSpies[0]).toHaveBeenCalledTimes(1);

    jest
      .spyOn(IdempotencyRecord, "updateOne")
      .mockRejectedValueOnce(new Error("Simulated single-entry idempotency failure"));

    const fail2 = await request(app)
      .post("/api/nutrition")
      .set("Authorization", `Bearer ${token}`)
      .send(payload);
    expect(fail2.status).toBe(500);
    expect(await NutritionEntry.countDocuments({ user: userId, date })).toBe(0);
    expect((await NutritionDayStatus.findOne({ user: userId, date }))?.trackingStatus).toBe(
      "complete"
    );
    expect(endSessionSpies[1]).toHaveBeenCalledTimes(1);

    // Retry succeeds atomically.
    const okRes = await request(app)
      .post("/api/nutrition")
      .set("Authorization", `Bearer ${token}`)
      .send(payload);
    expect(okRes.status).toBe(201);
    expect(await NutritionEntry.countDocuments({ user: userId, date })).toBe(1);
    expect((await NutritionDayStatus.findOne({ user: userId, date }))?.trackingStatus).toBe(
      "partial"
    );
  });

  it("handles concurrent identical and mismatched single-entry requests safely", async () => {
    const { userId, token } = await createIsolatedUser();
    const identicalPayload = {
      date: "2026-12-25",
      foodId: String(chickenDoc._id),
      foodName: chickenDoc.name,
      quantity: 150,
      unit: "g",
      clientRequestId: "single-conc-same-001",
    };

    const [s1, s2] = await Promise.all([
      request(app).post("/api/nutrition").set("Authorization", `Bearer ${token}`).send(identicalPayload),
      request(app).post("/api/nutrition").set("Authorization", `Bearer ${token}`).send(identicalPayload),
    ]);
    const sameStatuses = [s1.status, s2.status].sort((a, b) => a - b);
    expect(sameStatuses).toContain(201);
    const otherSame = sameStatuses[0] === 201 ? sameStatuses[1] : sameStatuses[0];
    expect([200, 409]).toContain(otherSame);
    expect(await NutritionEntry.countDocuments({ user: userId, date: "2026-12-25" })).toBe(1);

    const mismatchA = {
      date: "2026-12-26",
      foodId: String(riceDoc._id),
      foodName: riceDoc.name,
      quantity: 100,
      unit: "g",
      clientRequestId: "single-conc-diff-001",
    };
    const mismatchB = { ...mismatchA, quantity: 250 };
    const [m1, m2] = await Promise.all([
      request(app).post("/api/nutrition").set("Authorization", `Bearer ${token}`).send(mismatchA),
      request(app).post("/api/nutrition").set("Authorization", `Bearer ${token}`).send(mismatchB),
    ]);
    expect([m1.status, m2.status].sort((a, b) => a - b)).toEqual([201, 409]);
    const conflict = m1.status === 409 ? m1 : m2;
    expect(conflict.body.code).toBe("IDEMPOTENCY_KEY_REUSE");
    expect(await NutritionEntry.countDocuments({ user: userId, date: "2026-12-26" })).toBe(1);
  });

  it("prevents a stale owner from completing or releasing a newer owner's single-entry lease", async () => {
    const { userId, token } = await createIsolatedUser();

    // Case A: stale owner tries to complete after Request 2 reclaims and completes.
    const completeId = "single-stale-complete-1";
    const completePayload = {
      date: "2026-12-27",
      foodId: String(riceDoc._id),
      foodName: riceDoc.name,
      quantity: 100,
      unit: "g",
      clientRequestId: completeId,
    };
    await NutritionDayStatus.create({
      user: userId,
      date: "2026-12-27",
      trackingStatus: "complete",
    });

    const req1Paused = createDeferred<void>();
    const releaseReq1 = createDeferred<void>();
    const originalDowngrade = nutritionDayStatusRepository.downgradeCompleteToPartial.bind(
      nutritionDayStatusRepository
    );
    let downgradeCalls = 0;
    jest
      .spyOn(nutritionDayStatusRepository, "downgradeCompleteToPartial")
      .mockImplementation(async (...args) => {
        downgradeCalls += 1;
        if (downgradeCalls === 1) {
          req1Paused.resolve();
          await releaseReq1.promise;
        }
        return originalDowngrade(...args);
      });

    const req1Promise = request(app)
      .post("/api/nutrition")
      .set("Authorization", `Bearer ${token}`)
      .send(completePayload)
      .then((res) => res);

    await req1Paused.promise;
    const lease1 = await IdempotencyRecord.findOne({
      user: userId,
      key: `nutrition-entry:${completeId}`,
    });
    expect(lease1?.ownerToken).toBeTruthy();

    await IdempotencyRecord.updateOne(
      { _id: lease1!._id },
      { $set: { lockedUntil: new Date(Date.now() - 60_000) } }
    );

    const res2 = await request(app)
      .post("/api/nutrition")
      .set("Authorization", `Bearer ${token}`)
      .send(completePayload);
    expect(res2.status).toBe(201);

    const lease2 = await IdempotencyRecord.findOne({
      user: userId,
      key: `nutrition-entry:${completeId}`,
    });
    expect(lease2?.ownerToken).not.toBe(lease1?.ownerToken);

    releaseReq1.resolve();
    const res1 = await req1Promise;
    expect(res1.status).toBe(409);
    expect(res1.body.code).toBe("IDEMPOTENCY_LEASE_LOST");
    const entries = await NutritionEntry.find({ user: userId, date: "2026-12-27" });
    expect(entries).toHaveLength(1);
    expect(String(entries[0]._id)).toBe(String(res2.body.data._id));

    jest.restoreAllMocks();

    // Case B: stale owner fails in create() and must NOT delete Request 2's active in_progress lease.
    const releaseId = "single-stale-release-01";
    const releasePayload = {
      date: "2026-12-28",
      foodId: String(riceDoc._id),
      foodName: riceDoc.name,
      quantity: 120,
      unit: "g",
      clientRequestId: releaseId,
    };

    const failReq1Paused = createDeferred<void>();
    const allowFailReq1 = createDeferred<void>();
    const req2Paused = createDeferred<void>();
    const allowReq2 = createDeferred<void>();
    const originalCreate = nutritionRepository.create.bind(nutritionRepository);
    let createCalls = 0;

    jest.spyOn(nutritionRepository, "create").mockImplementation(async (...args) => {
      createCalls += 1;
      if (createCalls === 1) {
        failReq1Paused.resolve();
        await allowFailReq1.promise;
        throw new Error("Simulated single-entry create failure");
      }
      return originalCreate(...args);
    });
    jest
      .spyOn(nutritionDayStatusRepository, "downgradeCompleteToPartial")
      .mockImplementation(async (...args) => {
        req2Paused.resolve();
        await allowReq2.promise;
        return originalDowngrade(...args);
      });

    const staleReq = request(app)
      .post("/api/nutrition")
      .set("Authorization", `Bearer ${token}`)
      .send(releasePayload)
      .then((res) => res);

    await failReq1Paused.promise;
    const staleLease = await IdempotencyRecord.findOne({
      user: userId,
      key: `nutrition-entry:${releaseId}`,
    });
    await IdempotencyRecord.updateOne(
      { _id: staleLease!._id },
      { $set: { lockedUntil: new Date(Date.now() - 60_000) } }
    );

    const freshReq = request(app)
      .post("/api/nutrition")
      .set("Authorization", `Bearer ${token}`)
      .send(releasePayload)
      .then((res) => res);

    await req2Paused.promise;
    const freshLease = await IdempotencyRecord.findOne({
      user: userId,
      key: `nutrition-entry:${releaseId}`,
    });
    expect(freshLease?.status).toBe("in_progress");
    expect(freshLease?.ownerToken).not.toBe(staleLease?.ownerToken);

    allowFailReq1.resolve();
    const staleRes = await staleReq;
    expect(staleRes.status).toBe(500);

    const afterStaleFailure = await IdempotencyRecord.findOne({
      user: userId,
      key: `nutrition-entry:${releaseId}`,
    });
    expect(afterStaleFailure?.status).toBe("in_progress");
    expect(afterStaleFailure?.ownerToken).toBe(freshLease?.ownerToken);

    allowReq2.resolve();
    const freshRes = await freshReq;
    expect(freshRes.status).toBe(201);
    expect(await NutritionEntry.countDocuments({ user: userId, date: "2026-12-28" })).toBe(1);
  });

  it("retains the lease on UnknownTransactionCommitResult and replays a committed single entry on retry", async () => {
    const { userId, token } = await createIsolatedUser();
    const originalStartSession = mongoose.startSession.bind(mongoose);

    // Uncommitted uncertain result retains in_progress lease.
    const uncertainPayload = {
      date: "2026-12-29",
      foodId: String(riceDoc._id),
      foodName: riceDoc.name,
      quantity: 100,
      unit: "g",
      clientRequestId: "single-unknown-commit-1",
    };
    let endSessionSpy: jest.SpyInstance | undefined;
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
    const r1 = await request(app)
      .post("/api/nutrition")
      .set("Authorization", `Bearer ${token}`)
      .send(uncertainPayload);
    expect(r1.status).toBe(500);
    expect(endSessionSpy).toHaveBeenCalledTimes(1);
    const kept = await IdempotencyRecord.findOne({
      user: userId,
      key: "nutrition-entry:single-unknown-commit-1",
    });
    expect(kept?.status).toBe("in_progress");

    // Actually committed before lost ack -> retry replays 200 without duplicating.
    const lostAckPayload = {
      date: "2026-12-30",
      foodId: String(riceDoc._id),
      foodName: riceDoc.name,
      quantity: 100,
      unit: "g",
      clientRequestId: "single-lost-ack-00001",
    };
    let committedEntryId = "";
    jest.spyOn(mongoose, "startSession").mockImplementationOnce(async (...args) => {
      const session = await originalStartSession(...args);
      const origWithTx = session.withTransaction.bind(session);
      jest.spyOn(session, "withTransaction").mockImplementationOnce(async (fn, options) => {
        await origWithTx(fn, options);
        const doc = await NutritionEntry.findOne({ user: userId, date: "2026-12-30" });
        committedEntryId = String(doc?._id ?? "");
        throw Object.assign(new Error("Simulated commit ack lost"), {
          errorLabels: ["UnknownTransactionCommitResult"],
        });
      });
      return session;
    });
    const r2 = await request(app)
      .post("/api/nutrition")
      .set("Authorization", `Bearer ${token}`)
      .send(lostAckPayload);
    expect(r2.status).toBe(500);
    expect(committedEntryId).toBeTruthy();

    const replay = await request(app)
      .post("/api/nutrition")
      .set("Authorization", `Bearer ${token}`)
      .send(lostAckPayload);
    expect(replay.status).toBe(200);
    expect(String(replay.body.data._id)).toBe(committedEntryId);
    expect(await NutritionEntry.countDocuments({ user: userId, date: "2026-12-30" })).toBe(1);
  });

  it("collects ALL quick-log conflicts atomically without creating partial meal groups and keeps history immutable", async () => {
    const staleChickenSnapshot = {
      ...makeSnapshot(chickenDoc),
      calories: 120,
      fingerprint: "v1|100|g|120|31|0|3.6|",
    };

    const failRes = await request(app)
      .post("/api/nutrition/quick-log")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({
        date: "2026-12-23",
        mealCategory: "lunch",
        clientRequestId: "ql-atomic-fail-0001",
        items: [
          {
            foodId: String(chickenDoc._id),
            quantity: 150,
            unit: "g",
            catalogSnapshot: staleChickenSnapshot,
          },
          {
            foodId: deletedFoodId,
            foodName: "Temporary Bar Sync",
            quantity: 50,
            unit: "g",
          },
        ],
      });

    expect(failRes.status).toBe(404);
    expect(failRes.body.code).toBe("FOOD_NOT_AVAILABLE");
    expect(failRes.body.details.conflicts).toHaveLength(2);
    expect(failRes.body.details.conflicts.map((c: any) => c.reason)).toEqual([
      "catalog_changed",
      "unavailable_food",
    ]);

    expect(await NutritionEntry.countDocuments({ user: userAId })).toBe(0);
    expect(
      await IdempotencyRecord.findOne({
        user: userAId,
        key: "meal-log:ql-atomic-fail-0001",
      })
    ).toBeNull();

    const okPayload = {
      date: "2026-12-23",
      mealCategory: "lunch",
      clientRequestId: "ql-atomic-ok-00001",
      items: [
        {
          foodId: String(chickenDoc._id),
          quantity: 100,
          unit: "g",
          catalogSnapshot: makeSnapshot(chickenDoc),
        },
        {
          foodId: String(riceDoc._id),
          quantity: 100,
          unit: "g",
          catalogSnapshot: makeSnapshot(riceDoc),
        },
      ],
    };

    const ok1 = await request(app)
      .post("/api/nutrition/quick-log")
      .set("Authorization", `Bearer ${tokenA}`)
      .send(okPayload);
    expect(ok1.status).toBe(201);
    expect(ok1.body.data.entries).toHaveLength(2);
    expect(ok1.body.data.entries[0].calories).toBe(165);

    const ok2 = await request(app)
      .post("/api/nutrition/quick-log")
      .set("Authorization", `Bearer ${tokenA}`)
      .send(okPayload);
    expect(ok2.status).toBe(200);
    expect(ok2.body.data.mealGroupId).toBe(ok1.body.data.mealGroupId);
    expect(await NutritionEntry.countDocuments({ user: userAId })).toBe(2);

    await Food.updateOne({ _id: chickenDoc._id }, { $set: { calories: 210 } });
    const savedHistory = await NutritionEntry.findById(ok1.body.data.entries[0]._id);
    expect(savedHistory?.calories).toBe(165);

    await Food.updateOne({ _id: chickenDoc._id }, { $set: { calories: 165 } });
  });

  it("validates Idempotency-Key header strictly without creating leases for invalid values and preserves body precedence", async () => {
    const { userId, token } = await createIsolatedUser();
    const baseBody = {
      date: "2026-12-31",
      foodId: String(riceDoc._id),
      foodName: riceDoc.name,
      quantity: 100,
      unit: "g",
    };

    // Short (<8) and oversized (>100) headers reject with 400 and create zero IdempotencyRecords.
    const shortRes = await request(app)
      .post("/api/nutrition")
      .set("Authorization", `Bearer ${token}`)
      .set("Idempotency-Key", "short")
      .send(baseBody);
    expect(shortRes.status).toBe(400);
    expect(shortRes.body.code).toBe("INVALID_IDEMPOTENCY_KEY");

    const longRes = await request(app)
      .post("/api/nutrition")
      .set("Authorization", `Bearer ${token}`)
      .set("Idempotency-Key", "k".repeat(101))
      .send(baseBody);
    expect(longRes.status).toBe(400);
    expect(longRes.body.code).toBe("INVALID_IDEMPOTENCY_KEY");

    // Invalid header fails even when body.clientRequestId is valid.
    const invalidWithBodyRes = await request(app)
      .post("/api/nutrition")
      .set("Authorization", `Bearer ${token}`)
      .set("Idempotency-Key", "bad")
      .send({ ...baseBody, clientRequestId: "valid-body-key-0001" });
    expect(invalidWithBodyRes.status).toBe(400);
    expect(invalidWithBodyRes.body.code).toBe("INVALID_IDEMPOTENCY_KEY");
    expect(await IdempotencyRecord.countDocuments({ user: userId })).toBe(0);

    // Empty and whitespace-only headers are treated as absent.
    const emptyHeaderRes = await request(app)
      .post("/api/nutrition")
      .set("Authorization", `Bearer ${token}`)
      .set("Idempotency-Key", "")
      .send(baseBody);
    expect(emptyHeaderRes.status).toBe(201);

    const wsHeaderRes = await request(app)
      .post("/api/nutrition")
      .set("Authorization", `Bearer ${token}`)
      .set("Idempotency-Key", "     ")
      .send(baseBody);
    expect(wsHeaderRes.status).toBe(201);

    // Valid trimmed header (8..100 chars) works and replays identically.
    const validHeader = `  ${"h".repeat(8)}  `;
    const h1 = await request(app)
      .post("/api/nutrition")
      .set("Authorization", `Bearer ${token}`)
      .set("Idempotency-Key", validHeader)
      .send(baseBody);
    expect(h1.status).toBe(201);
    const h2 = await request(app)
      .post("/api/nutrition")
      .set("Authorization", `Bearer ${token}`)
      .set("Idempotency-Key", "h".repeat(8))
      .send(baseBody);
    expect(h2.status).toBe(200);
    expect(String(h2.body.data._id)).toBe(String(h1.body.data._id));

    // When both valid body.clientRequestId and valid header are provided, body key takes precedence.
    const prec1 = await request(app)
      .post("/api/nutrition")
      .set("Authorization", `Bearer ${token}`)
      .set("Idempotency-Key", "header-key-0000001")
      .send({ ...baseBody, clientRequestId: "body-key-precedence-1" });
    expect(prec1.status).toBe(201);
    expect(
      await IdempotencyRecord.findOne({
        user: userId,
        key: "nutrition-entry:body-key-precedence-1",
      })
    ).not.toBeNull();
    expect(
      await IdempotencyRecord.findOne({
        user: userId,
        key: "nutrition-entry:header-key-0000001",
      })
    ).toBeNull();

    // Boundary 100-char header succeeds cleanly.
    const max100 = "m".repeat(100);
    const mRes = await request(app)
      .post("/api/nutrition")
      .set("Authorization", `Bearer ${token}`)
      .set("Idempotency-Key", max100)
      .send(baseBody);
    expect(mRes.status).toBe(201);
  });

  it("applies apiMethodLimiter rate limiting to POST /api/nutrition", async () => {
    const { token } = await createIsolatedUser();
    const baseBody = {
      date: "2026-12-31",
      foodId: String(riceDoc._id),
      foodName: riceDoc.name,
      quantity: 50,
      unit: "g",
    };

    const responses = [];
    for (let i = 0; i < 31; i += 1) {
      // Sequential sends avoid spurious parallel write conflicts while exercising the 30/min limiter.
      responses.push(
        await request(app)
          .post("/api/nutrition")
          .set("Authorization", `Bearer ${token}`)
          .send(baseBody)
      );
    }

    expect(responses.slice(0, 30).every((r) => r.status === 201)).toBe(true);
    expect(responses[30].status).toBe(429);
    expect(responses[30].body.code).toBe("ERR_RATE_LIMITED");
  });

  it("retries bounded acquisition loop cleanly when an expired lease is deleted before CAS reclaim", async () => {
    const { userId, token } = await createIsolatedUser();
    const key = "cas-deleted-race-001";
    const body = {
      date: "2026-12-31",
      foodId: String(riceDoc._id),
      foodName: riceDoc.name,
      quantity: 100,
      unit: "g",
      clientRequestId: key,
    };
    const expiredDoc = await IdempotencyRecord.create({
      user: userId,
      key: `nutrition-entry:${key}`,
      requestHash: hashContext(makeEntryHashPayload(body)),
      ownerToken: "old-expired-tok",
      status: "in_progress",
      lockedUntil: new Date(Date.now() - 5_000),
      expiresAt: new Date(Date.now() + 3600_000),
    });

    // Simulate another process deleting the expired record between initial lookup and CAS reclaim.
    jest.spyOn(IdempotencyRecord, "findOneAndUpdate").mockImplementationOnce((async () => {
      await IdempotencyRecord.deleteOne({ _id: expiredDoc._id });
      return null;
    }) as any);

    const res = await request(app)
      .post("/api/nutrition")
      .set("Authorization", `Bearer ${token}`)
      .send(body);

    expect(res.status).toBe(201);
    expect(await NutritionEntry.countDocuments({ user: userId, date: "2026-12-31" })).toBe(1);

    // If deletion repeats past MAX_IDEMPOTENCY_ACQUIRE_ATTEMPTS (3), acquisition stops with 409.
    const boundedKey = "cas-deleted-bound-01";
    const boundedBody = { ...body, clientRequestId: boundedKey };
    let createCalls = 0;
    let casLookups = 0;
    jest.spyOn(IdempotencyRecord, "create").mockImplementation(async () => {
      createCalls += 1;
      throw Object.assign(new Error("E11000 dup"), { code: 11000 });
    });
    jest.spyOn(IdempotencyRecord, "findOne").mockImplementation((async () => {
      casLookups += 1;
      if (casLookups % 2 === 1) {
        return {
          _id: new mongoose.Types.ObjectId(),
          user: userId,
          key: `nutrition-entry:${boundedKey}`,
          requestHash: hashContext(makeEntryHashPayload(boundedBody)),
          ownerToken: "vanishing-tok",
          status: "in_progress",
          lockedUntil: new Date(Date.now() - 5_000),
        };
      }
      return null;
    }) as any);
    jest.spyOn(IdempotencyRecord, "findOneAndUpdate").mockResolvedValue(null as any);

    const boundedRes = await request(app)
      .post("/api/nutrition")
      .set("Authorization", `Bearer ${token}`)
      .send(boundedBody);
    expect(boundedRes.status).toBe(409);
    expect(boundedRes.body.code).toBe("IDEMPOTENCY_CONFLICT");
    expect(createCalls).toBe(3);
  });
});
