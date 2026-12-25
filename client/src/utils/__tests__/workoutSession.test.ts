import type { WorkoutSession } from "../../types";
import {
  computePrefillFromPrevious,
  copyPreviousSetValues,
  exercisesMatch,
  formatPreviousSessionSummary,
  getResolvedPreviousSets,
  normalizeExerciseName,
} from "../workoutSession";

function makeSession(exercises: WorkoutSession["exercises"]): WorkoutSession {
  return {
    id: "sess-1",
    workout: { _id: "w-1", name: "Push" },
    startedAt: "2026-12-25T08:00:00.000Z",
    status: "active",
    createdAt: "2026-12-25T08:00:00.000Z",
    updatedAt: "2026-12-25T08:00:00.000Z",
    exercises,
  };
}

describe("workoutSession helpers — Matching, Prefill & Copy Previous Set", () => {
  describe("exercise matching", () => {
    it("prefers exact exerciseId when both sides supply one and rejects conflicting IDs", () => {
      expect(
        exercisesMatch(
          { exerciseId: "ex-1", exerciseName: "Bench Press" },
          { exerciseId: "ex-1", exerciseName: "Flat Barbell Bench" }
        )
      ).toBe(true);
      expect(
        exercisesMatch(
          { exerciseId: "ex-1", exerciseName: "Bench Press" },
          { exerciseId: "ex-2", exerciseName: "Bench Press" }
        )
      ).toBe(false);
    });

    it("falls back to whitespace-collapsed normalized name equality and rejects invalid/partial names", () => {
      expect(normalizeExerciseName("  Bench   Press ")).toBe("bench press");
      expect(normalizeExerciseName("   ")).toBe("");
      expect(normalizeExerciseName("...")).toBe("");
      expect(
        exercisesMatch({ exerciseName: "Bench Press" }, { exerciseName: "  bench   press  " })
      ).toBe(true);
      expect(
        exercisesMatch({ exerciseName: "Bench Press" }, { exerciseName: "Incline Bench Press" })
      ).toBe(false);
    });
  });

  describe("getResolvedPreviousSets & formatPreviousSessionSummary", () => {
    it("prefers session progressionInsight.previousSets and falls back to latestPerformance.sets", () => {
      const exerciseWithSnapshot = {
        exerciseName: "Bench Press",
        plannedSets: 2,
        plannedReps: 10,
        progressionInsight: {
          reason: "Maintain",
          previousSets: [
            { setNumber: 2, weight: 60, reps: 9 },
            { setNumber: 1, weight: 60, reps: 10, rir: 2 },
          ],
        },
        sets: [],
      };
      const resolved = getResolvedPreviousSets(exerciseWithSnapshot, {
        weight: 50,
        setsCompleted: 1,
        totalReps: 8,
        sets: [{ setNumber: 1, weight: 50, reps: 8 }],
      });
      expect(resolved).toEqual([
        { setNumber: 1, weight: 60, reps: 10, rir: 2 },
        { setNumber: 2, weight: 60, reps: 9 },
      ]);

      const legacyExercise = {
        exerciseName: "Bench Press",
        plannedSets: 2,
        plannedReps: 10,
        sets: [],
      };
      expect(
        getResolvedPreviousSets(legacyExercise, {
          weight: 55,
          setsCompleted: 2,
          totalReps: 18,
          sets: [
            { setNumber: 1, weight: 55, reps: 10 },
            { setNumber: 2, weight: 55, reps: 8 },
          ],
        })
      ).toEqual([
        { setNumber: 1, weight: 55, reps: 10 },
        { setNumber: 2, weight: 55, reps: 8 },
      ]);
    });

    it("formats bodyweight sessions without showing 0 kg", () => {
      expect(
        formatPreviousSessionSummary([
          { setNumber: 1, weight: 0, reps: 12 },
          { setNumber: 2, weight: 0, reps: 10 },
        ])
      ).toBe("Bodyweight · 2 sets (12, 10 reps)");
      expect(
        formatPreviousSessionSummary([
          { setNumber: 1, weight: 0, reps: 12 },
          { setNumber: 2, weight: 5, reps: 8 },
        ])
      ).toBe("2 sets · BW × 12, 5 kg × 8");
      expect(
        formatPreviousSessionSummary([
          { setNumber: 1, weight: 60, reps: 10 },
          { setNumber: 2, weight: 60, reps: 8 },
        ])
      ).toBe("60 kg · 2 sets (10, 8 reps)");
    });
  });

  describe("computePrefillFromPrevious", () => {
    it("prefills editable weight and reps by set position without copying completed or RIR or assigning executionOrder", () => {
      const session = makeSession([
        {
          exerciseName: "Bench Press",
          plannedSets: 3,
          plannedReps: 10,
          plannedWeight: 50,
          progressionInsight: {
            reason: "Progress",
            previousSets: [
              { setNumber: 1, weight: 60, reps: 10, rir: 2 },
              { setNumber: 2, weight: 60, reps: 9, rir: 1 },
              { setNumber: 3, weight: 55, reps: 12, rir: 0 },
            ],
          },
          sets: [],
        },
      ]);

      const result = computePrefillFromPrevious(session, 0);
      expect(result.appliedCount).toBe(3);
      expect(result.skippedCount).toBe(0);
      expect(result.session.exercises[0].executionOrder).toBeUndefined();
      expect(result.session.exercises[0].sets).toEqual([
        { setNumber: 1, weight: 60, reps: 10, completed: false },
        { setNumber: 2, weight: 60, reps: 9, completed: false },
        { setNumber: 3, weight: 55, reps: 12, completed: false },
      ]);
    });

    it("handles fewer and more previous sets without inventing extra planned sets", () => {
      const fewerPrev = makeSession([
        {
          exerciseName: "Squat",
          plannedSets: 3,
          plannedReps: 5,
          plannedWeight: 100,
          progressionInsight: {
            reason: "Maintain",
            previousSets: [
              { setNumber: 1, weight: 95, reps: 5 },
              { setNumber: 2, weight: 95, reps: 5 },
            ],
          },
          sets: [],
        },
      ]);
      const fewerRes = computePrefillFromPrevious(fewerPrev, 0);
      expect(fewerRes.appliedCount).toBe(2);
      expect(fewerRes.totalCurrentSets).toBe(3);
      expect(fewerRes.totalPreviousSets).toBe(2);
      expect(fewerRes.session.exercises[0].sets).toEqual([
        { setNumber: 1, weight: 95, reps: 5, completed: false },
        { setNumber: 2, weight: 95, reps: 5, completed: false },
        { setNumber: 3, weight: 100, reps: 5, completed: false },
      ]);

      const morePrev = makeSession([
        {
          exerciseName: "Row",
          plannedSets: 2,
          plannedReps: 8,
          plannedWeight: 70,
          progressionInsight: {
            reason: "Maintain",
            previousSets: [
              { setNumber: 1, weight: 65, reps: 10 },
              { setNumber: 2, weight: 65, reps: 9 },
              { setNumber: 3, weight: 65, reps: 8 },
            ],
          },
          sets: [],
        },
      ]);
      const moreRes = computePrefillFromPrevious(morePrev, 0);
      expect(moreRes.appliedCount).toBe(2);
      expect(moreRes.session.exercises[0].sets).toHaveLength(2);
      expect(moreRes.totalPreviousSets).toBe(3);
    });

    it("preserves manually modified, drafted, and completed sets while returning zero changes on missing history", () => {
      const session = makeSession([
        {
          exerciseName: "Curl",
          plannedSets: 3,
          plannedReps: 12,
          plannedWeight: 12,
          progressionInsight: {
            reason: "Maintain",
            previousSets: [
              { setNumber: 1, weight: 15, reps: 12 },
              { setNumber: 2, weight: 15, reps: 11 },
              { setNumber: 3, weight: 15, reps: 10 },
            ],
          },
          sets: [
            { setNumber: 1, weight: 17.5, reps: 10, completed: true },
            { setNumber: 2, weight: 14, reps: 12, completed: false },
            { setNumber: 3, weight: 12, reps: 12, completed: false },
          ],
        },
        {
          exerciseName: "New Exercise",
          plannedSets: 2,
          plannedReps: 10,
          sets: [],
        },
      ]);

      const result = computePrefillFromPrevious(session, 0, {
        modifiedSetKeys: new Set(["sess-1:0:2"]),
        repsDrafts: {},
      });
      expect(result.appliedSetNumbers).toEqual([3]);
      expect(result.skippedCount).toBe(2);
      expect(result.session.exercises[0].sets).toEqual([
        { setNumber: 1, weight: 17.5, reps: 10, completed: true },
        { setNumber: 2, weight: 14, reps: 12, completed: false },
        { setNumber: 3, weight: 15, reps: 10, completed: false },
      ]);

      const noHistory = computePrefillFromPrevious(session, 1);
      expect(noHistory.appliedCount).toBe(0);
      expect(noHistory.totalPreviousSets).toBe(0);
    });
  });

  describe("copyPreviousSetValues", () => {
    it("copies weight and effective reps (including valid pending draft) without copying completed, RIR, or assigning executionOrder", () => {
      const session = makeSession([
        {
          exerciseName: "Press",
          plannedSets: 2,
          plannedReps: 10,
          plannedWeight: 40,
          sets: [
            { setNumber: 1, weight: 45, reps: 8, completed: true, rir: 1 },
            { setNumber: 2, weight: 40, reps: 10, completed: false, rir: 3 },
          ],
        },
      ]);

      const copied = copyPreviousSetValues(session, 0, 1, { "sess-1:0:1": "9" });
      expect(copied.copied).toBe(true);
      if (copied.copied) {
        expect(copied.session.exercises[0].executionOrder).toBeUndefined();
        expect(copied.session.exercises[0].sets[1]).toEqual({
          setNumber: 2,
          weight: 45,
          reps: 9,
          completed: false,
          rir: 3,
        });
      }

      const invalidSource = copyPreviousSetValues(session, 0, 1, { "sess-1:0:1": "" });
      expect(invalidSource).toEqual({ copied: false, reason: "invalid_source" });

      const completedTarget = copyPreviousSetValues(
        makeSession([
          {
            exerciseName: "Press",
            plannedSets: 2,
            plannedReps: 10,
            sets: [
              { setNumber: 1, weight: 45, reps: 8, completed: true },
              { setNumber: 2, weight: 40, reps: 10, completed: true },
            ],
          },
        ]),
        0,
        1
      );
      expect(completedTarget).toEqual({ copied: false, reason: "completed_target" });
    });
  });
});
