import {
  type ActivityDefinition,
  computeElapsedSecondsFromStart,
  createDefaultActivityMeasurementsFormState,
  formatDistanceMeters,
  formatDurationClock,
  formatDurationHuman,
  formatPaceSecondsPerKm,
  formatSpeedMetersPerSecond,
  groupActivitiesByType,
  validateAndBuildActivitySessionPayload,
} from "../activity";

const WALKING_DEF: ActivityDefinition = {
  id: "def-walk",
  slug: "walking",
  name: "Walking",
  description: "Steady walking.",
  activityType: "cardio",
  isActive: true,
  trackingProfile: "continuous_cardio",
  supportedMetrics: ["duration", "distance", "steps", "pace"],
  inputMode: "device_optional",
};

const RUNNING_DEF: ActivityDefinition = {
  id: "def-run",
  slug: "outdoor-running",
  name: "Outdoor Running",
  description: "Outdoor run.",
  activityType: "cardio",
  isActive: true,
  trackingProfile: "continuous_cardio",
  supportedMetrics: ["duration", "distance", "pace", "speed", "cadence"],
  inputMode: "device_optional",
};

const SPRINT_DEF: ActivityDefinition = {
  id: "def-sprint",
  slug: "sprint-intervals",
  name: "Sprint Intervals",
  description: "Intervals.",
  activityType: "cardio",
  isActive: true,
  trackingProfile: "interval_cardio",
  supportedMetrics: ["duration", "intervals", "work_duration", "rest_duration"],
  inputMode: "manual",
};

const CIRCUIT_DEF: ActivityDefinition = {
  id: "def-circuit",
  slug: "circuit-training",
  name: "Circuit Training",
  description: "Circuits.",
  activityType: "conditioning",
  isActive: true,
  trackingProfile: "round_based_conditioning",
  supportedMetrics: [
    "duration",
    "rounds",
    "work_duration",
    "rest_duration",
    "perceived_exertion",
  ],
  inputMode: "manual",
};

describe("activity types, formatting, and shared validation", () => {
  it("computes wall-clock elapsed duration strictly from currentTime - startedAt", () => {
    const startedAt = "2026-12-17T08:00:00.000Z";
    const fiveMinsLater = new Date("2026-12-17T08:05:12.400Z").getTime();

    expect(computeElapsedSecondsFromStart(startedAt, fiveMinsLater)).toBe(312);
    expect(formatDurationClock(312)).toBe("05:12");
    expect(formatDurationClock(3665)).toBe("01:01:05");
    expect(
      computeElapsedSecondsFromStart(
        "2026-12-17T08:10:00.000Z",
        fiveMinsLater
      )
    ).toBe(0);
  });

  it("formats durations, distances, pace, speed, and type groups cleanly", () => {
    expect(formatDurationHuman(45)).toBe("45s");
    expect(formatDurationHuman(3600)).toBe("1h 00m");
    expect(formatDistanceMeters(5200)).toBe("5.20 km");
    expect(formatDistanceMeters(450)).toBe("450 m");
    expect(formatPaceSecondsPerKm(305)).toBe("5:05 /km");
    expect(formatSpeedMetersPerSecond(3)).toBe("10.8 km/h (3.00 m/s)");

    const groups = groupActivitiesByType([CIRCUIT_DEF, WALKING_DEF, RUNNING_DEF]);
    expect(groups.map((g) => g.activityType)).toEqual(["cardio", "conditioning"]);
    expect(groups[0].items).toHaveLength(2);
  });

  it("builds capability-scoped live completion payloads without durationSeconds", () => {
    const form = createDefaultActivityMeasurementsFormState(RUNNING_DEF);
    form.distanceMeters = "5000";
    form.steps = "6200"; // unsupported for outdoor-running -> must not be submitted
    form.averageCadencePerMinute = "172";
    form.notes = " Strong finish ";

    const res = validateAndBuildActivitySessionPayload({
      activity: RUNNING_DEF,
      mode: "live_complete",
      form,
    });

    expect(res.ok).toBe(true);
    if (res.ok && res.mode === "live_complete") {
      expect(res.payload).toEqual({
        metrics: {
          distanceMeters: 5000,
          averageCadencePerMinute: 172,
        },
        notes: "Strong finish",
      });
      expect(res.payload.metrics).not.toHaveProperty("durationSeconds");
      expect(res.payload.metrics).not.toHaveProperty("steps");
    }
  });

  it("enforces interval and round details and sequential numbering", () => {
    const sprintForm = createDefaultActivityMeasurementsFormState(SPRINT_DEF);
    sprintForm.intervals = [];

    const missingIntervals = validateAndBuildActivitySessionPayload({
      activity: SPRINT_DEF,
      mode: "live_complete",
      form: sprintForm,
    });
    expect(missingIntervals.ok).toBe(false);
    if (!missingIntervals.ok) {
      expect(missingIntervals.errors.intervals).toMatch(/at least one interval/i);
    }

    sprintForm.intervals = [
      { workDurationSeconds: "30", restDurationSeconds: "60", distanceMeters: "200", perceivedExertion: "8" },
      { workDurationSeconds: "40", restDurationSeconds: "90", distanceMeters: "", perceivedExertion: "" },
    ];
    const validSprint = validateAndBuildActivitySessionPayload({
      activity: SPRINT_DEF,
      mode: "live_complete",
      form: sprintForm,
    });
    expect(validSprint.ok).toBe(true);
    if (validSprint.ok && validSprint.mode === "live_complete") {
      // Sprint Intervals does not support interval distance or perceivedExertion
      expect(validSprint.payload.intervals).toEqual([
        { sequence: 1, workDurationSeconds: 30, restDurationSeconds: 60 },
        { sequence: 2, workDurationSeconds: 40, restDurationSeconds: 90 },
      ]);
    }
  });

  it("validates manual historical logs for future dates, duration bounds, and ISO output", () => {
    const nowMs = new Date("2026-12-17T10:00:00.000Z").getTime();
    const walkForm = createDefaultActivityMeasurementsFormState(WALKING_DEF, nowMs);
    walkForm.startedAtLocal = "2026-12-17T05:30:00.000Z";
    walkForm.durationMinutes = "60";
    walkForm.durationSecondsPart = "0";
    walkForm.distanceMeters = "5200";
    walkForm.steps = "7100";
    walkForm.notes = "Morning walk";

    const valid = validateAndBuildActivitySessionPayload({
      activity: WALKING_DEF,
      mode: "manual_log",
      form: walkForm,
      nowMs,
    });
    expect(valid.ok).toBe(true);
    if (valid.ok && valid.mode === "manual_log") {
      expect(valid.payload).toEqual({
        activitySlug: "walking",
        startedAt: "2026-12-17T05:30:00.000Z",
        metrics: {
          durationSeconds: 3600,
          distanceMeters: 5200,
          steps: 7100,
        },
        notes: "Morning walk",
      });
    }

    // Future startedAt rejected
    const futureForm = { ...walkForm, startedAtLocal: "2026-12-17T11:00:00.000Z" };
    const invalidFuture = validateAndBuildActivitySessionPayload({
      activity: WALKING_DEF,
      mode: "manual_log",
      form: futureForm,
      nowMs,
    });
    expect(invalidFuture.ok).toBe(false);
    if (!invalidFuture.ok) {
      expect(invalidFuture.errors.startedAtLocal).toMatch(/future/i);
    }

    // Started before now, but duration pushes completedAt into future
    const spillsFutureForm = {
      ...walkForm,
      startedAtLocal: "2026-12-17T09:45:00.000Z",
      durationMinutes: "30",
    };
    const invalidSpill = validateAndBuildActivitySessionPayload({
      activity: WALKING_DEF,
      mode: "manual_log",
      form: spillsFutureForm,
      nowMs,
    });
    expect(invalidSpill.ok).toBe(false);
    if (!invalidSpill.ok) {
      expect(invalidSpill.errors.duration).toMatch(/future/i);
    }
  });
});
