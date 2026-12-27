import fs from "fs";
import path from "path";
import request from "supertest";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import app from "../../app";
import User from "../../models/User";
import Workout from "../../models/Workout";
import WorkoutSession from "../../models/WorkoutSession";
import Program from "../../models/Program";
import Food from "../../models/Food";
import Exercise from "../../models/Exercise";
import NutritionEntry from "../../models/NutritionEntry";
import ProgressEntry from "../../models/ProgressEntry";
import Conversation from "../../models/Conversation";
import Message from "../../models/Message";
import IdempotencyRecord from "../../models/IdempotencyRecord";
import { AIProvider } from "../../services/aiProvider.service";
import { catalogReadinessService } from "../../services/catalogReadiness.service";
import { AppError } from "../../errors/AppError";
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

describe("BodyForge AI — End-to-End Integration Suite", () => {
  let replSet: MongoMemoryReplSet;

  beforeAll(async () => {
    const systemBinary = getSystemMongodBinary();
    replSet = await MongoMemoryReplSet.create({
      ...(systemBinary ? { binary: { systemBinary } } : {}),
      replSet: { count: 1, storageEngine: "wiredTiger" },
    });
    const mongoUri = replSet.getUri("bodyforge_test_e2e_integration");
    await mongoose.connect(mongoUri);
    await Promise.all([
      User.init(),
      Workout.init(),
      WorkoutSession.init(),
      Program.init(),
      Food.init(),
      Exercise.init(),
      NutritionEntry.init(),
      ProgressEntry.init(),
      Conversation.init(),
      Message.init(),
      IdempotencyRecord.init(),
    ]);
    catalogReadinessService.invalidateCache();
  }, 60_000);

  afterAll(async () => {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
    if (replSet) {
      await replSet.stop();
    }
  }, 30_000);

  afterEach(() => {
    jest.restoreAllMocks();
    catalogReadinessService.invalidateCache();
  });

  it("enforces full auth lifecycle, HS256 JWT validation, and strict cross-user ownership isolation", async () => {
    // 1. Register User A
    const regA = await request(app).post("/api/auth/register").send({
      name: "Alice Integration",
      email: "alice-e2e@example.com",
      password: "Password123!",
    });
    expect(regA.status).toBe(201);
    expect(regA.body.success).toBe(true);
    expect(typeof regA.body.data?.token).toBe("string");
    const tokenA: string = regA.body.data.token;
    const userIdA: string = regA.body.data.user.id;

    // Verify JWT header enforces HS256 and matches userIdA
    const decodedComplete = jwt.decode(tokenA, { complete: true });
    expect(decodedComplete?.header.alg).toBe("HS256");

    // 2. Reject forged/none algorithm token and missing auth
    const unsignedHeader = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url");
    const unsignedPayload = Buffer.from(JSON.stringify({ id: userIdA })).toString("base64url");
    const algNoneToken = `${unsignedHeader}.${unsignedPayload}.`;
    const rejectedAlgNone = await request(app)
      .get("/api/users/me/profile")
      .set("Authorization", `Bearer ${algNoneToken}`);
    expect(rejectedAlgNone.status).toBe(401);

    const missingAuth = await request(app).get("/api/users/me/profile");
    expect(missingAuth.status).toBe(401);

    // 3. Login User A and fetch authenticated profile
    const loginA = await request(app).post("/api/auth/login").send({
      email: "alice-e2e@example.com",
      password: "Password123!",
    });
    expect(loginA.status).toBe(200);
    expect(loginA.body.data.user.id).toBe(userIdA);

    const profileA = await request(app)
      .get("/api/users/me/profile")
      .set("Authorization", `Bearer ${tokenA}`);
    expect(profileA.status).toBe(200);
    expect(profileA.body.data.user.id).toBe(userIdA);

    // 4. Register User B and seed resources owned by User A
    const regB = await request(app).post("/api/auth/register").send({
      name: "Bob Integration",
      email: "bob-e2e@example.com",
      password: "Password123!",
    });
    expect(regB.status).toBe(201);
    const tokenB: string = regB.body.data.token;

    const workoutRes = await request(app)
      .post("/api/workouts")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({
        name: "Alice Push",
        exercises: [{ name: "Bench Press (Barbell)", sets: 3, reps: 8, weight: 80 }],
      });
    expect(workoutRes.status).toBe(201);
    const workoutIdA = workoutRes.body.data.workout.id;

    const progressRes = await request(app)
      .post("/api/progress")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ date: "2026-12-01", weight: 75.5 });
    expect(progressRes.status).toBe(201);
    const progressIdA = progressRes.body.data.entry._id;

    const convRes = await request(app)
      .post("/api/conversations")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ title: "Alice Coaching" });
    expect(convRes.status).toBe(201);
    const convIdA = convRes.body.data.conversation._id;

    // 5. User B cannot access or mutate User A's workouts, progress, conversations, or uploads
    const bGetWorkout = await request(app)
      .get(`/api/workouts/${workoutIdA}`)
      .set("Authorization", `Bearer ${tokenB}`);
    expect(bGetWorkout.status).toBe(404);

    const bGetProgress = await request(app)
      .get(`/api/progress/${progressIdA}`)
      .set("Authorization", `Bearer ${tokenB}`);
    expect(bGetProgress.status).toBe(404);

    const bGetConv = await request(app)
      .get(`/api/conversations/${convIdA}`)
      .set("Authorization", `Bearer ${tokenB}`);
    expect(bGetConv.status).toBe(404);

    const bDeleteOtherUpload = await request(app)
      .delete(`/api/upload/image?publicId=${encodeURIComponent(`bodyforge/users/${userIdA}/progress/img1`)}`)
      .set("Authorization", `Bearer ${tokenB}`);
    // Cloudinary service rejects cross-tenant path with 403 (or 503 if Cloudinary credentials are absent in CI)
    expect([403, 503]).toContain(bDeleteOtherUpload.status);
  });

  it("handles regex-special exercise names across workout lifecycle, idempotent replay, and analytics", async () => {
    const user = await User.create({
      name: "Lift Tester",
      email: "lift-e2e@example.com",
      password: "HashedPassword123!",
    });
    const token = jwt.sign({ id: user._id.toString() }, env.jwtSecret, {
      expiresIn: "1h",
      algorithm: "HS256",
    });

    await Exercise.create({
      name: "Bench Press (Barbell)",
      category: "strength",
      equipment: "barbell",
      primaryMuscles: ["chest"],
      secondaryMuscles: ["triceps"],
      difficulty: "intermediate",
      instructions: ["Press barbell smoothly."],
    });

    const createRes = await request(app)
      .post("/api/workouts")
      .set("Authorization", `Bearer ${token}`)
      .send({
        name: "Upper Heavy",
        exercises: [{ name: "Bench Press (Barbell)", sets: 3, reps: 8, weight: 80 }],
      });
    expect(createRes.status).toBe(201);
    const workoutId = createRes.body.data.workout.id;

    // Start workout session
    const startRes = await request(app)
      .post("/api/workout-sessions")
      .set("Authorization", `Bearer ${token}`)
      .send({ workoutId });
    expect(startRes.status).toBe(201);
    const session = startRes.body.data.session;
    const sessionId = session.id;

    // Update session with Idempotency-Key + expectedUpdatedAt
    const updateBody = {
      exercises: [
        {
          exerciseName: "Bench Press (Barbell)",
          plannedSets: 3,
          plannedReps: 8,
          plannedWeight: 80,
          sets: [
            { setNumber: 1, weight: 85, reps: 8, completed: true },
            { setNumber: 2, weight: 85, reps: 8, completed: true },
          ],
        },
      ],
      expectedUpdatedAt: session.updatedAt,
    };

    const updateRes = await request(app)
      .patch(`/api/workout-sessions/${sessionId}`)
      .set("Authorization", `Bearer ${token}`)
      .set("Idempotency-Key", "e2e-update-key-1")
      .send(updateBody);
    expect(updateRes.status).toBe(200);
    const updatedAt = updateRes.body.data.session.updatedAt;

    // Complete session with Idempotency-Key and replay the exact completion request
    const completeRes1 = await request(app)
      .post(`/api/workout-sessions/${sessionId}/complete`)
      .set("Authorization", `Bearer ${token}`)
      .set("Idempotency-Key", "e2e-complete-key-1")
      .send({ expectedUpdatedAt: updatedAt });
    expect(completeRes1.status).toBe(200);
    expect(completeRes1.body.data.session.status).toBe("completed");

    const completeRes2 = await request(app)
      .post(`/api/workout-sessions/${sessionId}/complete`)
      .set("Authorization", `Bearer ${token}`)
      .set("Idempotency-Key", "e2e-complete-key-1")
      .send({ expectedUpdatedAt: updatedAt });
    expect(completeRes2.status).toBe(200);
    expect(completeRes2.body.data.session.id).toBe(sessionId);

    // Analytics & progression must match literal "(Barbell)" without regex failure
    const progressionRes = await request(app)
      .get(`/api/progression/${encodeURIComponent("Bench Press (Barbell)")}?plannedSets=3&plannedReps=8`)
      .set("Authorization", `Bearer ${token}`);
    expect(progressionRes.status).toBe(200);
    expect(progressionRes.body.data.latestPerformance.weight).toBe(85);

    const readinessRes = await request(app)
      .get("/api/analytics/readiness")
      .set("Authorization", `Bearer ${token}`);
    expect(readinessRes.status).toBe(200);
    const chestStat = readinessRes.body.data.muscleGroups.find(
      (m: { muscle: string }) => m.muscle === "Chest"
    );
    expect(chestStat.lastTrainedAt).not.toBeNull();
  });

  it("enforces strict Program schema validation and prevents ownership mass-assignment on PATCH", async () => {
    const userA = await User.create({
      name: "Prog Owner",
      email: "prog-a-e2e@example.com",
      password: "HashedPassword123!",
    });
    const userB = await User.create({
      name: "Attacker",
      email: "prog-b-e2e@example.com",
      password: "HashedPassword123!",
    });
    const tokenA = jwt.sign({ id: userA._id.toString() }, env.jwtSecret, {
      expiresIn: "1h",
      algorithm: "HS256",
    });

    const workout = await Workout.create({
      user: userA._id,
      name: "Program Workout",
      exercises: [{ name: "Squat", sets: 3, reps: 5, weight: 100 }],
    });

    // Reject malformed program payload
    const badCreate = await request(app)
      .post("/api/programs")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({
        name: "Invalid Program",
        startDate: "invalid-date",
        timezone: "UTC",
        weeks: [{ days: [{ dayIndex: 0, workoutId: null }] }],
      });
    expect(badCreate.status).toBe(400);

    // Valid ProgramBuilderPage payload succeeds
    const validCreate = await request(app)
      .post("/api/programs")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({
        name: "Hypertrophy Split",
        goal: "",
        startDate: "2026-12-01",
        timezone: "UTC",
        weeks: [
          {
            days: Array.from({ length: 7 }, (_, i) => ({
              dayIndex: i,
              workoutId: i === 0 ? workout._id.toString() : null,
            })),
          },
        ],
      });
    expect(validCreate.status).toBe(201);
    const programId = validCreate.body.data.program.id;

    // Attempt mass-assignment of `user` ownership on PATCH
    const takeoverAttempt = await request(app)
      .patch(`/api/programs/${programId}`)
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ user: userB._id.toString(), status: "active" });
    expect(takeoverAttempt.status).toBe(400);

    const persistedProgram = await Program.findById(programId);
    expect(persistedProgram?.user.toString()).toBe(userA._id.toString());
    expect(persistedProgram?.status).toBe("draft");
  });

  it("enforces empty food catalog 503 guards and full nutrition CRUD macro determinism", async () => {
    const user = await User.create({
      name: "Nutrition Tester",
      email: "nutrition-e2e@example.com",
      password: "HashedPassword123!",
    });
    const token = jwt.sign({ id: user._id.toString() }, env.jwtSecret, {
      expiresIn: "1h",
      algorithm: "HS256",
    });

    await Food.deleteMany({});
    catalogReadinessService.invalidateCache();

    const extractSpy = jest.spyOn(AIProvider, "extractFoodFromText");

    // Empty catalog must fail fast with 503 on both search and analyze-log before calling Gemini
    const emptySearch = await request(app)
      .get("/api/nutrition/foods/search?q=chicken")
      .set("Authorization", `Bearer ${token}`);
    expect(emptySearch.status).toBe(503);

    const emptyAnalyze = await request(app)
      .post("/api/nutrition/analyze-log")
      .set("Authorization", `Bearer ${token}`)
      .send({ text: "200g chicken breast" });
    expect(emptyAnalyze.status).toBe(503);
    expect(extractSpy).not.toHaveBeenCalled();

    // Seed Food catalog entry & invalidate cache
    await Food.create({
      name: "Chicken Breast, grilled",
      aliases: ["chicken"],
      category: "Meat",
      baseQuantity: 100,
      baseUnit: "g",
      calories: 165,
      protein: 31,
      carbs: 0,
      fat: 4,
      source: "E2E Seed",
      servings: [],
    });
    catalogReadinessService.invalidateCache();

    const searchRes = await request(app)
      .get("/api/nutrition/foods/search?q=chicken")
      .set("Authorization", `Bearer ${token}`);
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.data.length).toBeGreaterThan(0);

    // Create nutrition entry — server calculates macros deterministically
    const addRes = await request(app)
      .post("/api/nutrition")
      .set("Authorization", `Bearer ${token}`)
      .send({
        date: "2026-12-13",
        foodName: "Chicken Breast, grilled",
        quantity: 200,
        unit: "g",
      });
    expect(addRes.status).toBe(201);
    expect(addRes.body.data.calories).toBe(330);
    expect(addRes.body.data.protein).toBe(62);
    const entryId = addRes.body.data._id;

    // Update quantity and verify recalculated macros
    const patchRes = await request(app)
      .patch(`/api/nutrition/${entryId}`)
      .set("Authorization", `Bearer ${token}`)
      .send({ quantity: 100 });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data.calories).toBe(165);

    const summaryRes = await request(app)
      .get("/api/nutrition/summary?date=2026-12-13")
      .set("Authorization", `Bearer ${token}`);
    expect(summaryRes.status).toBe(200);
    expect(summaryRes.body.data.totalCalories).toBe(165);

    const delRes = await request(app)
      .delete(`/api/nutrition/${entryId}`)
      .set("Authorization", `Bearer ${token}`);
    expect(delRes.status).toBe(200);

    const persisted = await NutritionEntry.findById(entryId);
    expect(persisted).toBeNull();
  });

  it("preserves SSE statusCode on normalized errors and suppresses raw internal errors mid-stream", async () => {
    const user = await User.create({
      name: "Coach Tester",
      email: "coach-e2e@example.com",
      password: "HashedPassword123!",
    });
    const token = jwt.sign({ id: user._id.toString() }, env.jwtSecret, {
      expiresIn: "1h",
      algorithm: "HS256",
    });

    const conv = await Conversation.create({
      userId: user._id,
      title: "SSE Error Fidelity",
    });

    // 1. Mock Gemini 429 quota exhaustion mid-stream
    jest
      .spyOn(AIProvider, "streamConversationalCoaching")
      .mockRejectedValueOnce(new AppError("AI quota exhausted", 429, true, "AI_QUOTA_EXHAUSTED"));

    const res429 = await request(app)
      .post(`/api/conversations/${conv._id.toString()}/generate`)
      .set("Authorization", `Bearer ${token}`)
      .set("Accept", "text/event-stream")
      .send({ message: "Help me train", stream: true });

    expect(res429.status).toBe(200);
    expect(res429.text).toContain("event: error");
    expect(res429.text).toContain('"statusCode":429');

    // 2. Mock unexpected raw internal error leaking URI string
    jest
      .spyOn(AIProvider, "streamConversationalCoaching")
      .mockRejectedValueOnce(new Error("Internal DB fault: mongodb+srv://user:RAW_SECRET@cluster0.net/db"));

    const resSanitized = await request(app)
      .post(`/api/conversations/${conv._id.toString()}/generate`)
      .set("Authorization", `Bearer ${token}`)
      .set("Accept", "text/event-stream")
      .send({ message: "Help me recover", stream: true });

    expect(resSanitized.status).toBe(200);
    expect(resSanitized.text).toContain("event: error");
    expect(resSanitized.text).toContain('"statusCode":503');
    expect(resSanitized.text).not.toContain("RAW_SECRET");
    expect(resSanitized.text).not.toContain("mongodb+srv://");
  });
});
