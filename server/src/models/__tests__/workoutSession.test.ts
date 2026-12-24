import mongoose from "mongoose";
import WorkoutSession from "../WorkoutSession";

describe("WorkoutSession Model — Per-Set Previous Performance Snapshot", () => {
  const userId = new mongoose.Types.ObjectId();
  const workoutId = new mongoose.Types.ObjectId();

  it("validates progressionInsight with previousSets and previousTotalReps", () => {
    const session = new WorkoutSession({
      user: userId,
      workout: workoutId,
      status: "active",
      exercises: [
        {
          exerciseName: "Incline Dumbbell Curl",
          plannedSets: 3,
          plannedReps: 12,
          plannedWeight: 20.5,
          progressionInsight: {
            reason: "Maintain 20.5 kg and increase total reps.",
            previousWeight: 20.5,
            previousReps: 36,
            previousTotalReps: 36,
            previousSets: [
              { setNumber: 1, weight: 20.5, reps: 15 },
              { setNumber: 2, weight: 20.5, reps: 12 },
              { setNumber: 3, weight: 20.5, reps: 9 },
            ],
          },
          sets: [],
        },
      ],
    });

    expect(session.validateSync()).toBeUndefined();
    const obj = session.toObject();
    expect(obj.exercises[0].progressionInsight?.previousTotalReps).toBe(36);
    expect(obj.exercises[0].progressionInsight?.previousSets).toEqual([
      { setNumber: 1, weight: 20.5, reps: 15 },
      { setNumber: 2, weight: 20.5, reps: 12 },
      { setNumber: 3, weight: 20.5, reps: 9 },
    ]);
  });

  it("keeps legacy progressionInsight without previousSets readable with previousSets undefined", () => {
    const session = new WorkoutSession({
      user: userId,
      workout: workoutId,
      status: "active",
      exercises: [
        {
          exerciseName: "Bench Press",
          plannedSets: 3,
          plannedReps: 10,
          plannedWeight: 60,
          progressionInsight: {
            reason: "Maintain 60 kg",
            previousWeight: 60,
            previousReps: 30,
          },
          sets: [],
        },
      ],
    });

    expect(session.validateSync()).toBeUndefined();
    const obj = session.toObject();
    expect(obj.exercises[0].progressionInsight?.previousWeight).toBe(60);
    expect(obj.exercises[0].progressionInsight?.previousReps).toBe(30);
    expect(obj.exercises[0].progressionInsight?.previousSets).toBeUndefined();
  });

  it("rejects invalid previousSets entries", () => {
    const session = new WorkoutSession({
      user: userId,
      workout: workoutId,
      status: "active",
      exercises: [
        {
          exerciseName: "Squat",
          plannedSets: 3,
          plannedReps: 8,
          progressionInsight: {
            reason: "Maintain",
            previousSets: [{ setNumber: 0, weight: -5, reps: 0 }],
          },
          sets: [],
        },
      ],
    });

    const err = session.validateSync();
    expect(err).toBeDefined();
  });

  it("supports optional integer rir values (0, 1, 2, 10) and preserves omitted rir on legacy sets", () => {
    const session = new WorkoutSession({
      user: userId,
      workout: workoutId,
      status: "completed",
      exercises: [
        {
          exerciseName: "Bench Press",
          plannedSets: 5,
          plannedReps: 8,
          sets: [
            { setNumber: 1, weight: 80, reps: 8, completed: true },
            { setNumber: 2, weight: 80, reps: 8, completed: true, rir: 0 },
            { setNumber: 3, weight: 80, reps: 8, completed: true, rir: 1 },
            { setNumber: 4, weight: 80, reps: 8, completed: true, rir: 2 },
            { setNumber: 5, weight: 70, reps: 10, completed: true, rir: 10 },
          ],
        },
      ],
    });

    expect(session.validateSync()).toBeUndefined();
    const obj = session.toObject();
    expect(obj.exercises[0].sets[0].rir).toBeUndefined();
    expect(obj.exercises[0].sets[1].rir).toBe(0);
    expect(obj.exercises[0].sets[2].rir).toBe(1);
    expect(obj.exercises[0].sets[3].rir).toBe(2);
    expect(obj.exercises[0].sets[4].rir).toBe(10);
  });

  it.each([-1, 11, 2.5])("rejects out-of-range or non-integer rir (%s)", (invalidRir) => {
    const session = new WorkoutSession({
      user: userId,
      workout: workoutId,
      status: "active",
      exercises: [
        {
          exerciseName: "Bench Press",
          plannedSets: 1,
          plannedReps: 8,
          sets: [{ setNumber: 1, weight: 80, reps: 8, completed: true, rir: invalidRir }],
        },
      ],
    });

    expect(session.validateSync()).toBeDefined();
  });

  it("supports optional positive integer executionOrder and preserves omitted executionOrder for legacy sessions", () => {
    const session = new WorkoutSession({
      user: userId,
      workout: workoutId,
      status: "active",
      exercises: [
        {
          exerciseName: "Bench Press",
          plannedSets: 3,
          plannedReps: 8,
          executionOrder: 1,
          sets: [],
        },
        {
          exerciseName: "Cable Fly",
          plannedSets: 3,
          plannedReps: 12,
          sets: [],
        },
        {
          exerciseName: "Shoulder Press",
          plannedSets: 3,
          plannedReps: 10,
          executionOrder: 2,
          sets: [],
        },
      ],
    });

    expect(session.validateSync()).toBeUndefined();
    const obj = session.toObject();
    expect(obj.exercises[0].executionOrder).toBe(1);
    expect(obj.exercises[1].executionOrder).toBeUndefined();
    expect(obj.exercises[2].executionOrder).toBe(2);
  });

  it.each([0, -1, 1.5])("rejects invalid executionOrder (%s)", (invalidOrder) => {
    const session = new WorkoutSession({
      user: userId,
      workout: workoutId,
      status: "active",
      exercises: [
        {
          exerciseName: "Bench Press",
          plannedSets: 3,
          plannedReps: 8,
          executionOrder: invalidOrder,
          sets: [],
        },
      ],
    });

    expect(session.validateSync()).toBeDefined();
  });
});
