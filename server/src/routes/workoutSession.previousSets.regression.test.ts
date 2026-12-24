import request from "supertest";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";
import app from "../app";
import User from "../models/User";
import Workout from "../models/Workout";
import WorkoutSession from "../models/WorkoutSession";
import { env } from "../config/env";
import { SafeWorkoutSession } from "../services/workoutSession.service";

describe("WorkoutSession API — Per-Set Historical Performance Regression", () => {
  const userId = new mongoose.Types.ObjectId().toString();
  const token = jwt.sign(
    { id: userId, email: "previous-sets-test@example.com" },
    env.jwtSecret,
    { expiresIn: "1h", algorithm: "HS256" }
  );
  let workoutId: string;

  beforeAll(async () => {
    const mongoUri = "mongodb://127.0.0.1:27017/bodyforge_test_previous_sets";
    await mongoose.connect(mongoUri);
    await Promise.all([
      User.deleteMany({}),
      Workout.deleteMany({}),
      WorkoutSession.deleteMany({}),
    ]);

    await User.create({
      _id: userId,
      name: "Previous Sets Tester",
      email: "previous-sets-test@example.com",
      password: "HashedPassword123!",
    });

    const workout = await Workout.create({
      user: userId,
      name: "Upper Pull & Arms",
      exercises: [
        { name: "Incline Dumbbell Curl", sets: 3, reps: 12, weight: 20.5 },
      ],
    });
    workoutId = workout._id.toString();

    await WorkoutSession.create({
      user: userId,
      workout: workoutId,
      status: "completed",
      startedAt: new Date(Date.now() - 2 * 86_400_000),
      completedAt: new Date(Date.now() - 2 * 86_400_000 + 30 * 60_000),
      exercises: [
        {
          exerciseName: "Incline Dumbbell Curl",
          plannedSets: 3,
          plannedReps: 12,
          plannedWeight: 20.5,
          sets: [
            { setNumber: 3, weight: 20.5, reps: 9, completed: true },
            { setNumber: 1, weight: 20.5, reps: 15, completed: true },
            { setNumber: 2, weight: 20.5, reps: 12, completed: true },
            { setNumber: 4, weight: 20.5, reps: 6, completed: false },
          ],
        },
      ],
    });
  });

  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  it("attaches ordered previousSets on startSession, preserves them across GET and PATCH, and reads legacy sessions cleanly", async () => {
    // 1. Start new session -> progressionInsight includes per-set snapshot
    const startRes = await request(app)
      .post("/api/workout-sessions")
      .set("Authorization", `Bearer ${token}`)
      .send({ workoutId });

    expect(startRes.status).toBe(201);
    const createdSession = startRes.body.data.session as SafeWorkoutSession;
    const insight = createdSession.exercises[0].progressionInsight;

    expect(insight).toBeDefined();
    expect(insight?.previousWeight).toBe(20.5);
    expect(insight?.previousReps).toBe(36);
    expect(insight?.previousTotalReps).toBe(36);
    expect(insight?.previousSets).toEqual([
      { setNumber: 1, weight: 20.5, reps: 15 },
      { setNumber: 2, weight: 20.5, reps: 12 },
      { setNumber: 3, weight: 20.5, reps: 9 },
    ]);

    // 2. PATCH session update (simulating client sending back exercises) retains previousSets
    const patchRes = await request(app)
      .patch(`/api/workout-sessions/${createdSession.id}`)
      .set("Authorization", `Bearer ${token}`)
      .set("Idempotency-Key", "prev-sets-patch-1")
      .send({
        exercises: [
          {
            ...createdSession.exercises[0],
            sets: [{ setNumber: 1, weight: 20.5, reps: 8, completed: true }],
          },
        ],
        expectedUpdatedAt: createdSession.updatedAt,
      });

    expect(patchRes.status).toBe(200);
    const updatedSession = patchRes.body.data.session as SafeWorkoutSession;
    expect(updatedSession.exercises[0].progressionInsight?.previousSets).toEqual([
      { setNumber: 1, weight: 20.5, reps: 15 },
      { setNumber: 2, weight: 20.5, reps: 12 },
      { setNumber: 3, weight: 20.5, reps: 9 },
    ]);

    // 3. GET by id confirms persistence in DB
    const getRes = await request(app)
      .get(`/api/workout-sessions/${createdSession.id}`)
      .set("Authorization", `Bearer ${token}`);

    expect(getRes.status).toBe(200);
    expect(getRes.body.data.session.exercises[0].progressionInsight.previousSets).toEqual([
      { setNumber: 1, weight: 20.5, reps: 15 },
      { setNumber: 2, weight: 20.5, reps: 12 },
      { setNumber: 3, weight: 20.5, reps: 9 },
    ]);

    // 4. Legacy session stored without previousSets remains readable without fabricating previousSets
    const legacySession = await WorkoutSession.create({
      user: userId,
      workout: workoutId,
      status: "completed",
      exercises: [
        {
          exerciseName: "Incline Dumbbell Curl",
          plannedSets: 3,
          plannedReps: 12,
          plannedWeight: 20.5,
          progressionInsight: {
            reason: "Maintain 20.5 kg",
            previousWeight: 20.5,
            previousReps: 45,
          },
          sets: [{ setNumber: 1, weight: 20.5, reps: 15, completed: true }],
        },
      ],
    });

    const legacyGetRes = await request(app)
      .get(`/api/workout-sessions/${legacySession._id.toString()}`)
      .set("Authorization", `Bearer ${token}`);

    expect(legacyGetRes.status).toBe(200);
    expect(legacyGetRes.body.data.session.exercises[0].progressionInsight).toEqual({
      reason: "Maintain 20.5 kg",
      previousWeight: 20.5,
      previousReps: 45,
    });
    expect(legacyGetRes.body.data.session.exercises[0].progressionInsight.previousSets).toBeUndefined();

    // 5. Optional RIR persists cleanly via PATCH/GET and rejects invalid out-of-range values
    const rirPatchRes = await request(app)
      .patch(`/api/workout-sessions/${createdSession.id}`)
      .set("Authorization", `Bearer ${token}`)
      .set("Idempotency-Key", "rir-patch-1")
      .send({
        exercises: [
          {
            ...createdSession.exercises[0],
            sets: [
              { setNumber: 1, weight: 20.5, reps: 15, completed: true, rir: 0 },
              { setNumber: 2, weight: 20.5, reps: 12, completed: true, rir: 2 },
              { setNumber: 3, weight: 20.5, reps: 9, completed: true, rir: null },
            ],
          },
        ],
        expectedUpdatedAt: updatedSession.updatedAt,
      });

    expect(rirPatchRes.status).toBe(200);
    expect(rirPatchRes.body.data.session.exercises[0].sets).toEqual([
      { setNumber: 1, weight: 20.5, reps: 15, completed: true, rir: 0 },
      { setNumber: 2, weight: 20.5, reps: 12, completed: true, rir: 2 },
      { setNumber: 3, weight: 20.5, reps: 9, completed: true },
    ]);

    const rirGetRes = await request(app)
      .get(`/api/workout-sessions/${createdSession.id}`)
      .set("Authorization", `Bearer ${token}`);

    expect(rirGetRes.status).toBe(200);
    expect(rirGetRes.body.data.session.exercises[0].sets[0].rir).toBe(0);
    expect(rirGetRes.body.data.session.exercises[0].sets[1].rir).toBe(2);
    expect(rirGetRes.body.data.session.exercises[0].sets[2].rir).toBeUndefined();

    const invalidRirRes = await request(app)
      .patch(`/api/workout-sessions/${createdSession.id}`)
      .set("Authorization", `Bearer ${token}`)
      .set("Idempotency-Key", "rir-patch-invalid")
      .send({
        exercises: [
          {
            ...createdSession.exercises[0],
            sets: [{ setNumber: 1, weight: 20.5, reps: 15, completed: true, rir: 11 }],
          },
        ],
      });

    expect(invalidRirRes.status).toBe(400);

    // 6. executionOrder persists out-of-order metadata across PATCH/GET and rejects invalid or duplicate values
    const secondWorkout = await Workout.create({
      user: userId,
      name: "Flexible Upper Day",
      exercises: [
        { name: "Bench Press", sets: 3, reps: 8, weight: 60 },
        { name: "Incline DB Press", sets: 3, reps: 10, weight: 22.5 },
        { name: "Cable Fly", sets: 3, reps: 12, weight: 15 },
      ],
    });
    const flexSession = await WorkoutSession.create({
      user: userId,
      workout: secondWorkout._id,
      status: "active",
      exercises: [
        { exerciseName: "Bench Press", plannedSets: 3, plannedReps: 8, plannedWeight: 60, sets: [] },
        { exerciseName: "Incline DB Press", plannedSets: 3, plannedReps: 10, plannedWeight: 22.5, sets: [] },
        { exerciseName: "Cable Fly", plannedSets: 3, plannedReps: 12, plannedWeight: 15, sets: [] },
      ],
    });

    const flexPatchRes = await request(app)
      .patch(`/api/workout-sessions/${flexSession._id.toString()}`)
      .set("Authorization", `Bearer ${token}`)
      .set("Idempotency-Key", "exec-order-patch-1")
      .send({
        exercises: [
          {
            exerciseName: "Bench Press",
            plannedSets: 3,
            plannedReps: 8,
            plannedWeight: 60,
            executionOrder: 2,
            sets: [{ setNumber: 1, weight: 60, reps: 8, completed: true }],
          },
          {
            exerciseName: "Incline DB Press",
            plannedSets: 3,
            plannedReps: 10,
            plannedWeight: 22.5,
            sets: [],
          },
          {
            exerciseName: "Cable Fly",
            plannedSets: 3,
            plannedReps: 12,
            plannedWeight: 15,
            executionOrder: 1,
            sets: [{ setNumber: 1, weight: 15, reps: 12, completed: true }],
          },
        ],
        expectedUpdatedAt: flexSession.updatedAt.toISOString(),
      });

    expect(flexPatchRes.status).toBe(200);
    expect(flexPatchRes.body.data.session.exercises.map((e: any) => e.exerciseName)).toEqual([
      "Bench Press",
      "Incline DB Press",
      "Cable Fly",
    ]);
    expect(flexPatchRes.body.data.session.exercises.map((e: any) => e.executionOrder)).toEqual([
      2,
      undefined,
      1,
    ]);

    const flexGetRes = await request(app)
      .get(`/api/workout-sessions/${flexSession._id.toString()}`)
      .set("Authorization", `Bearer ${token}`);
    expect(flexGetRes.status).toBe(200);
    expect(flexGetRes.body.data.session.exercises[0].executionOrder).toBe(2);
    expect(flexGetRes.body.data.session.exercises[1].executionOrder).toBeUndefined();
    expect(flexGetRes.body.data.session.exercises[2].executionOrder).toBe(1);

    const dupOrderRes = await request(app)
      .patch(`/api/workout-sessions/${flexSession._id.toString()}`)
      .set("Authorization", `Bearer ${token}`)
      .set("Idempotency-Key", "exec-order-patch-dup")
      .send({
        exercises: [
          {
            exerciseName: "Bench Press",
            plannedSets: 3,
            plannedReps: 8,
            executionOrder: 1,
            sets: [],
          },
          {
            exerciseName: "Incline DB Press",
            plannedSets: 3,
            plannedReps: 10,
            executionOrder: 1,
            sets: [],
          },
        ],
        expectedUpdatedAt: flexPatchRes.body.data.session.updatedAt,
      });
    expect(dupOrderRes.status).toBe(400);
    expect(JSON.stringify(dupOrderRes.body)).toContain("Duplicate executionOrder");
  });
});
