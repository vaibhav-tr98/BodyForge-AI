import { updateSessionSchema } from "./workoutSession.validation";

describe("Workout Session Validation", () => {
  it("passes when exercises <= 100 and sets <= 50", () => {
    const validData = {
      exercises: [
        {
          exerciseName: "Bench Press",
          plannedSets: 3,
          plannedReps: 10,
          sets: [
            { setNumber: 1, weight: 100, reps: 10, completed: true }
          ]
        }
      ]
    };
    const result = updateSessionSchema.safeParse(validData);
    expect(result.success).toBe(true);
  });

  it("fails when exercises > 100", () => {
    const manyExercises = Array.from({ length: 101 }, (_, i) => ({
      exerciseName: `Exercise ${i}`,
      plannedSets: 1,
      plannedReps: 1,
      sets: []
    }));
    
    const result = updateSessionSchema.safeParse({ exercises: manyExercises });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0].message).toContain("Maximum of 100 exercises");
    }
  });

  it("fails when sets > 50", () => {
    const manySets = Array.from({ length: 51 }, (_, i) => ({
      setNumber: i + 1,
      weight: 100,
      reps: 10,
      completed: true
    }));
    
    const data = {
      exercises: [
        {
          exerciseName: "Bench Press",
          plannedSets: 1,
          plannedReps: 1,
          sets: manySets
        }
      ]
    };
    
    const result = updateSessionSchema.safeParse(data);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0].message).toContain("Maximum of 50 sets");
    }
  });

  it("preserves progressionInsight.previousSets and previousTotalReps during session updates", () => {
    const payload = {
      exercises: [
        {
          exerciseName: "Incline Dumbbell Curl",
          plannedSets: 3,
          plannedReps: 12,
          plannedWeight: 20.5,
          progressionInsight: {
            reason: "Maintain 20.5 kg",
            previousWeight: 20.5,
            previousReps: 36,
            previousTotalReps: 36,
            previousSets: [
              { setNumber: 1, weight: 20.5, reps: 15 },
              { setNumber: 2, weight: 20.5, reps: 12 },
              { setNumber: 3, weight: 20.5, reps: 9 },
            ],
          },
          sets: [{ setNumber: 1, weight: 20.5, reps: 15, completed: true }],
        },
      ],
    };

    const result = updateSessionSchema.safeParse(payload);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.exercises[0].progressionInsight?.previousTotalReps).toBe(36);
      expect(result.data.exercises[0].progressionInsight?.previousSets).toEqual([
        { setNumber: 1, weight: 20.5, reps: 15 },
        { setNumber: 2, weight: 20.5, reps: 12 },
        { setNumber: 3, weight: 20.5, reps: 9 },
      ]);
    }
  });

  it("rejects malformed previousSets inside progressionInsight", () => {
    const payload = {
      exercises: [
        {
          exerciseName: "Squat",
          plannedSets: 3,
          plannedReps: 10,
          progressionInsight: {
            reason: "Maintain",
            previousSets: [{ setNumber: 0, weight: -5, reps: 0 }],
          },
          sets: [],
        },
      ],
    };

    const result = updateSessionSchema.safeParse(payload);
    expect(result.success).toBe(false);
  });

  it("accepts optional integer rir (0, 1, 2, 10), treats null/omitted as unrecorded, and rejects invalid values", () => {
    const validPayload = {
      exercises: [
        {
          exerciseName: "Overhead Press",
          plannedSets: 5,
          plannedReps: 8,
          sets: [
            { setNumber: 1, weight: 40, reps: 8, completed: true },
            { setNumber: 2, weight: 40, reps: 8, completed: true, rir: null },
            { setNumber: 3, weight: 40, reps: 8, completed: true, rir: 0 },
            { setNumber: 4, weight: 40, reps: 8, completed: true, rir: 1 },
            { setNumber: 5, weight: 40, reps: 8, completed: true, rir: 2 },
            { setNumber: 6, weight: 35, reps: 10, completed: true, rir: 10 },
          ],
        },
      ],
    };

    const validResult = updateSessionSchema.safeParse(validPayload);
    expect(validResult.success).toBe(true);
    if (validResult.success) {
      const sets = validResult.data.exercises[0].sets;
      expect(sets[0].rir).toBeUndefined();
      expect("rir" in sets[1]).toBe(false);
      expect(sets[2].rir).toBe(0);
      expect(sets[3].rir).toBe(1);
      expect(sets[4].rir).toBe(2);
      expect(sets[5].rir).toBe(10);
    }

    for (const invalidRir of [-1, 11, 1.5, "2"]) {
      const badResult = updateSessionSchema.safeParse({
        exercises: [
          {
            exerciseName: "Overhead Press",
            plannedSets: 1,
            plannedReps: 8,
            sets: [{ setNumber: 1, weight: 40, reps: 8, completed: true, rir: invalidRir }],
          },
        ],
      });
      expect(badResult.success).toBe(false);
    }
  });

  it("accepts valid optional executionOrder values, omits null/undefined, and rejects invalid or duplicate orders", () => {
    const validPayload = {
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
          executionOrder: null,
          sets: [],
        },
        {
          exerciseName: "Shoulder Press",
          plannedSets: 3,
          plannedReps: 10,
          executionOrder: 2,
          sets: [],
        },
        {
          exerciseName: "Lateral Raise",
          plannedSets: 3,
          plannedReps: 15,
          sets: [],
        },
      ],
    };

    const validResult = updateSessionSchema.safeParse(validPayload);
    expect(validResult.success).toBe(true);
    if (validResult.success) {
      expect(validResult.data.exercises[0].executionOrder).toBe(1);
      expect("executionOrder" in validResult.data.exercises[1]).toBe(false);
      expect(validResult.data.exercises[2].executionOrder).toBe(2);
      expect("executionOrder" in validResult.data.exercises[3]).toBe(false);
    }

    for (const badOrder of [0, -2, 1.5, "2"]) {
      const badResult = updateSessionSchema.safeParse({
        exercises: [
          {
            exerciseName: "Bench Press",
            plannedSets: 3,
            plannedReps: 8,
            executionOrder: badOrder,
            sets: [],
          },
        ],
      });
      expect(badResult.success).toBe(false);
    }

    const duplicateResult = updateSessionSchema.safeParse({
      exercises: [
        {
          exerciseName: "Bench Press",
          plannedSets: 3,
          plannedReps: 8,
          executionOrder: 1,
          sets: [],
        },
        {
          exerciseName: "Shoulder Press",
          plannedSets: 3,
          plannedReps: 10,
          executionOrder: 1,
          sets: [],
        },
      ],
    });
    expect(duplicateResult.success).toBe(false);
    if (!duplicateResult.success) {
      expect(duplicateResult.error.issues[0].message).toContain("Duplicate executionOrder");
    }
  });
});
