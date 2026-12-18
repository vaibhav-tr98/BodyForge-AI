import mongoose from "mongoose";
import { ACTIVITY_CATALOG_DEFINITIONS } from "../../data/activityCatalog";
import ActivitySession from "../ActivitySession";
import {
  computeDerivedActivityMetrics,
  validateSessionMeasurementsAgainstDefinition,
} from "../../utils/activitySessionMetrics";

const bySlug = (slug: string) => {
  const found = ACTIVITY_CATALOG_DEFINITIONS.find((item) => item.slug === slug);
  if (!found) {
    throw new Error(`Missing catalog fixture for slug "${slug}"`);
  }
  return found;
};

describe("ActivitySession Model, Lifecycle & Capability Validation", () => {
  const sampleUserId = new mongoose.Types.ObjectId();
  const sampleDefinitionId = new mongoose.Types.ObjectId();

  describe("Mongoose schema validation & lifecycle invariants", () => {
    it("accepts valid in_progress, completed, and abandoned sessions", () => {
      const startedAt = new Date("2026-12-17T06:00:00.000Z");

      const inProgress = new ActivitySession({
        userId: sampleUserId,
        activityDefinitionId: sampleDefinitionId,
        activitySlug: "outdoor-running",
        activityName: "Outdoor Running",
        activityType: "cardio",
        trackingProfile: "continuous_cardio",
        entryMode: "live",
        recordingSource: "manual",
        status: "in_progress",
        startedAt,
      });
      expect(inProgress.validateSync()).toBeUndefined();

      const completed = new ActivitySession({
        userId: sampleUserId,
        activityDefinitionId: sampleDefinitionId,
        activitySlug: "walking",
        activityName: "Walking",
        activityType: "cardio",
        trackingProfile: "continuous_cardio",
        entryMode: "manual_log",
        recordingSource: "manual",
        status: "completed",
        startedAt,
        completedAt: new Date("2026-12-17T07:00:00.000Z"),
        durationSeconds: 3600,
        metrics: {
          distanceMeters: 5200,
          steps: 7100,
        },
        notes: "Steady morning walk",
      });
      expect(completed.validateSync()).toBeUndefined();

      const abandoned = new ActivitySession({
        userId: sampleUserId,
        activityDefinitionId: sampleDefinitionId,
        activitySlug: "hiit",
        activityName: "HIIT",
        activityType: "conditioning",
        trackingProfile: "round_based_conditioning",
        entryMode: "live",
        recordingSource: "manual",
        status: "abandoned",
        startedAt,
        abandonedAt: new Date("2026-12-17T06:05:00.000Z"),
      });
      expect(abandoned.validateSync()).toBeUndefined();
    });

    it("rejects invalid activity references, snapshots, recordingSource, and lifecycle statuses", () => {
      const missingOwnershipAndSnapshot = new ActivitySession({
        activitySlug: "walking",
        status: "in_progress",
        startedAt: new Date(),
      });
      const err1 = missingOwnershipAndSnapshot.validateSync();
      expect(err1?.errors.userId).toBeDefined();
      expect(err1?.errors.activityDefinitionId).toBeDefined();
      expect(err1?.errors.activityName).toBeDefined();
      expect(err1?.errors.activityType).toBeDefined();
      expect(err1?.errors.trackingProfile).toBeDefined();

      const invalidEnums = new ActivitySession({
        userId: sampleUserId,
        activityDefinitionId: sampleDefinitionId,
        activitySlug: "barbell-squat",
        activityName: "Barbell Squat",
        activityType: "strength",
        trackingProfile: "gps_only",
        recordingSource: "apple_healthkit",
        status: "paused",
        startedAt: new Date(),
      });
      const err2 = invalidEnums.validateSync();
      expect(err2?.errors.activityType).toBeDefined();
      expect(err2?.errors.trackingProfile).toBeDefined();
      expect(err2?.errors.recordingSource).toBeDefined();
      expect(err2?.errors.status).toBeDefined();
    });

    it("enforces metric bounds, integer checks, and heart rate coherence", () => {
      const base = {
        userId: sampleUserId,
        activityDefinitionId: sampleDefinitionId,
        activitySlug: "treadmill-running",
        activityName: "Treadmill Running",
        activityType: "cardio" as const,
        trackingProfile: "continuous_cardio" as const,
        entryMode: "manual_log" as const,
        recordingSource: "manual" as const,
        status: "completed" as const,
        startedAt: new Date("2026-12-17T06:00:00.000Z"),
        completedAt: new Date("2026-12-17T06:30:00.000Z"),
        durationSeconds: 1800,
      };

      const invalidFields = new ActivitySession({
        ...base,
        metrics: {
          distanceMeters: -10,
          steps: 100.5,
          elevationGainMeters: -2,
          averageCadencePerMinute: 450,
          averageHeartRateBpm: 20,
          maximumHeartRateBpm: 280,
          perceivedExertion: 11,
        },
      });
      const err = invalidFields.validateSync();
      expect(err?.errors["metrics.distanceMeters"]).toBeDefined();
      expect(err?.errors["metrics.steps"]).toBeDefined();
      expect(err?.errors["metrics.elevationGainMeters"]).toBeDefined();
      expect(err?.errors["metrics.averageCadencePerMinute"]).toBeDefined();
      expect(err?.errors["metrics.averageHeartRateBpm"]).toBeDefined();
      expect(err?.errors["metrics.maximumHeartRateBpm"]).toBeDefined();
      expect(err?.errors["metrics.perceivedExertion"]).toBeDefined();

      const incoherentHeartRate = new ActivitySession({
        ...base,
        metrics: {
          averageHeartRateBpm: 170,
          maximumHeartRateBpm: 155,
        },
      });
      expect(incoherentHeartRate.validateSync()?.errors.metrics).toBeDefined();
    });

    it("enforces interval and round ordering, bounds, and max array sizes", () => {
      const startedAt = new Date("2026-12-17T06:00:00.000Z");

      const badIntervalOrdering = new ActivitySession({
        userId: sampleUserId,
        activityDefinitionId: sampleDefinitionId,
        activitySlug: "sprint-intervals",
        activityName: "Sprint Intervals",
        activityType: "cardio",
        trackingProfile: "interval_cardio",
        status: "completed",
        startedAt,
        completedAt: new Date("2026-12-17T06:10:00.000Z"),
        durationSeconds: 600,
        intervals: [
          { sequence: 1, workDurationSeconds: 30, restDurationSeconds: 60 },
          { sequence: 3, workDurationSeconds: 30, restDurationSeconds: 60 },
        ],
      });
      expect(badIntervalOrdering.validateSync()?.errors.intervals).toBeDefined();

      const badRoundDuration = new ActivitySession({
        userId: sampleUserId,
        activityDefinitionId: sampleDefinitionId,
        activitySlug: "circuit-training",
        activityName: "Circuit Training",
        activityType: "conditioning",
        trackingProfile: "round_based_conditioning",
        status: "completed",
        startedAt,
        completedAt: new Date("2026-12-17T06:10:00.000Z"),
        durationSeconds: 600,
        rounds: [{ sequence: 1, durationSeconds: 0, restDurationSeconds: 30 }],
      });
      expect(
        badRoundDuration.validateSync()?.errors["rounds.0.durationSeconds"]
      ).toBeDefined();

      const tooManyRounds = Array.from({ length: 101 }, (_, idx) => ({
        sequence: idx + 1,
        durationSeconds: 30,
      }));
      const oversizedRounds = new ActivitySession({
        userId: sampleUserId,
        activityDefinitionId: sampleDefinitionId,
        activitySlug: "circuit-training",
        activityName: "Circuit Training",
        activityType: "conditioning",
        trackingProfile: "round_based_conditioning",
        status: "completed",
        startedAt,
        completedAt: new Date("2026-12-17T07:00:00.000Z"),
        durationSeconds: 3600,
        rounds: tooManyRounds,
      });
      expect(oversizedRounds.validateSync()?.errors.rounds).toBeDefined();
    });

    it("enforces lifecycle timestamp and positive duration invariants", () => {
      const startedAt = new Date("2026-12-17T06:00:00.000Z");

      const completedMissingDuration = new ActivitySession({
        userId: sampleUserId,
        activityDefinitionId: sampleDefinitionId,
        activitySlug: "walking",
        activityName: "Walking",
        activityType: "cardio",
        trackingProfile: "continuous_cardio",
        status: "completed",
        startedAt,
        completedAt: new Date("2026-12-17T06:20:00.000Z"),
      });
      expect(
        completedMissingDuration.validateSync()?.errors.durationSeconds
      ).toBeDefined();

      const completedEarlierThanStart = new ActivitySession({
        userId: sampleUserId,
        activityDefinitionId: sampleDefinitionId,
        activitySlug: "walking",
        activityName: "Walking",
        activityType: "cardio",
        trackingProfile: "continuous_cardio",
        status: "completed",
        startedAt,
        completedAt: new Date("2026-12-17T05:50:00.000Z"),
        durationSeconds: 600,
      });
      expect(
        completedEarlierThanStart.validateSync()?.errors.completedAt
      ).toBeDefined();

      const inProgressWithCompletion = new ActivitySession({
        userId: sampleUserId,
        activityDefinitionId: sampleDefinitionId,
        activitySlug: "walking",
        activityName: "Walking",
        activityType: "cardio",
        trackingProfile: "continuous_cardio",
        status: "in_progress",
        startedAt,
        completedAt: new Date("2026-12-17T06:20:00.000Z"),
        durationSeconds: 1200,
      });
      const err = inProgressWithCompletion.validateSync();
      expect(err?.errors.completedAt).toBeDefined();
      expect(err?.errors.durationSeconds).toBeDefined();

      const abandonedWithoutTimestamp = new ActivitySession({
        userId: sampleUserId,
        activityDefinitionId: sampleDefinitionId,
        activitySlug: "walking",
        activityName: "Walking",
        activityType: "cardio",
        trackingProfile: "continuous_cardio",
        status: "abandoned",
        startedAt,
      });
      expect(
        abandonedWithoutTimestamp.validateSync()?.errors.abandonedAt
      ).toBeDefined();
    });
  });

  describe("Central definition capability validation & derived metrics", () => {
    it("accepts capability-aligned payloads across cardio, mobility, and conditioning definitions", () => {
      expect(() =>
        validateSessionMeasurementsAgainstDefinition(bySlug("walking"), {
          durationSeconds: 3600,
          metrics: { distanceMeters: 5200, steps: 7100 },
        })
      ).not.toThrow();

      expect(() =>
        validateSessionMeasurementsAgainstDefinition(bySlug("outdoor-running"), {
          durationSeconds: 1800,
          metrics: { distanceMeters: 5000, averageCadencePerMinute: 172 },
        })
      ).not.toThrow();

      expect(() =>
        validateSessionMeasurementsAgainstDefinition(bySlug("sprint-intervals"), {
          durationSeconds: 900,
          intervals: [
            { sequence: 1, workDurationSeconds: 30, restDurationSeconds: 90 },
            { sequence: 2, workDurationSeconds: 30, restDurationSeconds: 90 },
          ],
        })
      ).not.toThrow();

      expect(() =>
        validateSessionMeasurementsAgainstDefinition(bySlug("static-stretching"), {
          durationSeconds: 600,
          metrics: { perceivedExertion: 3 },
        })
      ).not.toThrow();

      expect(() =>
        validateSessionMeasurementsAgainstDefinition(bySlug("circuit-training"), {
          durationSeconds: 1500,
          metrics: { perceivedExertion: 8 },
          rounds: [
            { sequence: 1, durationSeconds: 240, restDurationSeconds: 60 },
            { sequence: 2, durationSeconds: 240, restDurationSeconds: 60 },
          ],
        })
      ).not.toThrow();

      // Mobility Flow allows optional rounds without restDurationSeconds
      expect(() =>
        validateSessionMeasurementsAgainstDefinition(bySlug("mobility-flow"), {
          durationSeconds: 900,
          rounds: [{ sequence: 1, durationSeconds: 450, perceivedExertion: 4 }],
        })
      ).not.toThrow();
    });

    it("rejects unsupported metrics and enforces interval/round requirements on completion", () => {
      // Outdoor running does not declare steps
      expect(() =>
        validateSessionMeasurementsAgainstDefinition(bySlug("outdoor-running"), {
          durationSeconds: 1800,
          metrics: { distanceMeters: 4000, steps: 5000 },
        })
      ).toThrow(/steps/i);

      // Static stretching does not accept distance
      expect(() =>
        validateSessionMeasurementsAgainstDefinition(bySlug("static-stretching"), {
          durationSeconds: 600,
          metrics: { distanceMeters: 200 },
        })
      ).toThrow(/distance/i);

      // Sprint intervals does not declare distance or perceived_exertion inside intervals
      expect(() =>
        validateSessionMeasurementsAgainstDefinition(bySlug("sprint-intervals"), {
          durationSeconds: 600,
          intervals: [
            {
              sequence: 1,
              workDurationSeconds: 30,
              restDurationSeconds: 60,
              distanceMeters: 200,
            },
          ],
        })
      ).toThrow(/distance/i);

      // Sprint intervals requires intervals upon completion
      expect(() =>
        validateSessionMeasurementsAgainstDefinition(bySlug("sprint-intervals"), {
          durationSeconds: 600,
        })
      ).toThrow(/requires at least one interval record/i);

      // Circuit training requires rounds upon completion
      expect(() =>
        validateSessionMeasurementsAgainstDefinition(bySlug("circuit-training"), {
          durationSeconds: 1200,
          metrics: { perceivedExertion: 7 },
        })
      ).toThrow(/requires at least one round record/i);

      // Mobility flow does not declare rest_duration for rounds
      expect(() =>
        validateSessionMeasurementsAgainstDefinition(bySlug("mobility-flow"), {
          durationSeconds: 900,
          rounds: [{ sequence: 1, durationSeconds: 300, restDurationSeconds: 30 }],
        })
      ).toThrow(/rest_duration/i);
    });

    it("computes derived speed, pace, and interval/round totals without storing duplicate aggregates", () => {
      const runningDerived = computeDerivedActivityMetrics({
        durationSeconds: 1500,
        metrics: { distanceMeters: 5000 },
      });
      expect(runningDerived).toEqual({
        averageSpeedMetersPerSecond: 3.33,
        averagePaceSecondsPerKm: 300,
      });

      const intervalDerived = computeDerivedActivityMetrics({
        durationSeconds: 600,
        intervals: [
          { sequence: 1, workDurationSeconds: 30, restDurationSeconds: 60 },
          { sequence: 2, workDurationSeconds: 45, restDurationSeconds: 75 },
        ],
      });
      expect(intervalDerived).toEqual({
        intervalCount: 2,
        totalWorkDurationSeconds: 75,
        totalRestDurationSeconds: 135,
      });

      const roundDerived = computeDerivedActivityMetrics({
        durationSeconds: 900,
        rounds: [
          { sequence: 1, durationSeconds: 240, restDurationSeconds: 60 },
          { sequence: 2, durationSeconds: 240, restDurationSeconds: 60 },
        ],
      });
      expect(roundDerived).toEqual({
        roundCount: 2,
        totalRoundDurationSeconds: 480,
        totalRestDurationSeconds: 120,
      });
    });
  });
});
