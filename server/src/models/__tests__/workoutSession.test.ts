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
});
