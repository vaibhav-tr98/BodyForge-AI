import mongoose from "mongoose";
import { workoutDataAuditService } from "../workoutDataAudit.service";

describe("WorkoutDataAuditService — Read-Only Training Data Quality Diagnostics", () => {
  it("flags short durations, clustered timestamps, implausible sets, demo names, and progression window distortion while preserving legitimate short sessions", () => {
    const baseTime = new Date("2026-12-10T10:00:00.000Z").getTime();

    const report = workoutDataAuditService.inspectSessions([
      // Legitimate 20-min quick 1-set finisher -> NOT flagged as short duration
      {
        _id: new mongoose.Types.ObjectId(),
        workout: { name: "Quick Mobility & Squat" },
        startedAt: new Date(baseTime - 2 * 86_400_000),
        completedAt: new Date(baseTime - 2 * 86_400_000 + 20 * 60_000),
        status: "completed",
        exercises: [
          {
            exerciseName: "Barbell Squat",
            plannedSets: 3,
            plannedReps: 5,
            sets: [
              { setNumber: 1, weight: 100, reps: 5, completed: true },
              { setNumber: 2, weight: 100, reps: 5, completed: true },
              { setNumber: 3, weight: 100, reps: 5, completed: true },
            ],
          },
        ],
      },
      // Suspicious 30-second test run #1
      {
        _id: new mongoose.Types.ObjectId(),
        workout: { name: "Demo Push Test" },
        startedAt: new Date(baseTime),
        completedAt: new Date(baseTime + 30_000),
        status: "completed",
        exercises: [
          {
            exerciseName: "Barbell Bench Press",
            plannedSets: 3,
            plannedReps: 8,
            sets: Array.from({ length: 14 }, (_, idx) => ({
              setNumber: idx + 1,
              weight: 80,
              reps: 8,
              completed: true,
            })),
          },
        ],
      },
      // Clustered 1 minute after run #1
      {
        _id: new mongoose.Types.ObjectId(),
        workout: { name: "Push Day" },
        startedAt: new Date(baseTime + 65_000),
        completedAt: new Date(baseTime + 90_000),
        status: "completed",
        exercises: [
          {
            exerciseName: "Barbell Bench Press",
            plannedSets: 3,
            plannedReps: 8,
            sets: [
              { setNumber: 1, weight: 80, reps: 8, completed: true },
              { setNumber: 2, weight: 80, reps: 8, completed: true },
            ],
          },
        ],
      },
      // Clustered 1 minute after run #2 -> pushes bench press cluster >= 2
      {
        _id: new mongoose.Types.ObjectId(),
        workout: { name: "Push Day" },
        startedAt: new Date(baseTime + 130_000),
        completedAt: new Date(baseTime + 150_000),
        status: "completed",
        exercises: [
          {
            exerciseName: "Barbell Bench Press",
            plannedSets: 3,
            plannedReps: 8,
            sets: [
              { setNumber: 1, weight: 80, reps: 8, completed: true },
              { setNumber: 2, weight: 80, reps: 8, completed: true },
            ],
          },
        ],
      },
    ]);

    expect(report.totalCompletedSessions).toBe(4);
    expect(report.flaggedSessionCount).toBe(3);
    const codes = new Set(report.findings.map((f) => f.code));
    expect(codes.has("SHORT_DURATION")).toBe(true);
    expect(codes.has("CLUSTERED_TIMESTAMPS")).toBe(true);
    expect(codes.has("IMPLAUSIBLE_SET_COUNT")).toBe(true);
    expect(codes.has("POTENTIAL_DEMO_NAME")).toBe(true);
    expect(codes.has("PROGRESSION_WINDOW_DISTORTION")).toBe(true);
    expect(report.limitations[0]).toContain("excludeFromAnalytics");
    expect(report.safeFutureRecommendation).toContain("user-controlled");
  });

  it("ignores active sessions and does not falsely flag a legitimate 1-set express session", () => {
    const t0 = new Date("2026-12-12T08:00:00.000Z").getTime();
    const report = workoutDataAuditService.inspectSessions([
      {
        _id: new mongoose.Types.ObjectId(),
        workout: { name: "Express Deadlifts" },
        startedAt: new Date(t0),
        completedAt: new Date(t0 + 90_000),
        status: "completed",
        exercises: [
          {
            exerciseName: "Deadlift",
            plannedSets: 1,
            plannedReps: 5,
            sets: [{ setNumber: 1, weight: 140, reps: 5, completed: true }],
          },
        ],
      },
      {
        _id: new mongoose.Types.ObjectId(),
        workout: { name: "In Progress" },
        startedAt: new Date(t0 + 100_000),
        completedAt: null,
        status: "active",
        exercises: [],
      },
    ]);

    expect(report.totalCompletedSessions).toBe(1);
    expect(report.flaggedSessionCount).toBe(0);
    expect(report.findings).toHaveLength(0);
  });
});
