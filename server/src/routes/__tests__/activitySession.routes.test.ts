import mongoose from "mongoose";
import request from "supertest";
import app from "../../app";
import { ACTIVITY_CATALOG_DEFINITIONS } from "../../data/activityCatalog";
import ActivityDefinition from "../../models/ActivityDefinition";
import ActivitySession from "../../models/ActivitySession";
import Exercise from "../../models/Exercise";
import { generateToken } from "../../utils/generateToken";

const mintUserToken = () => {
  const userId = new mongoose.Types.ObjectId().toString();
  return { userId, token: generateToken(userId) };
};

describe("ActivitySession API — Lifecycle, Security, Concurrency & Regression", () => {
  const testMongoUri =
    process.env.MONGO_URI && process.env.MONGO_URI.startsWith("mongodb")
      ? process.env.MONGO_URI.replace(/\/[^/?]+(\?|$)/, "/bodyforge_test_activity_sessions$1")
      : "mongodb://127.0.0.1:27017/bodyforge_test_activity_sessions";

  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(testMongoUri);
    }

    await Promise.all([
      ActivityDefinition.deleteMany({}),
      ActivitySession.deleteMany({}),
      Exercise.deleteMany({}),
    ]);

    await Promise.all([
      ActivityDefinition.init(),
      ActivitySession.init(),
      Exercise.init(),
    ]);

    await ActivityDefinition.create([
      ...ACTIVITY_CATALOG_DEFINITIONS,
      {
        slug: "inactive-cardio-activity",
        name: "Inactive Cardio Activity",
        description: "Deactivated catalogue entry for rejection tests.",
        activityType: "cardio",
        category: "archived",
        isActive: false,
        trackingProfile: "continuous_cardio",
        supportedMetrics: ["duration", "distance"],
        inputMode: "manual",
      },
    ]);

    await Exercise.create({
      name: "Barbell Back Squat",
      category: "strength",
      equipment: "barbell",
      primaryMuscles: ["quadriceps"],
      secondaryMuscles: ["glutes"],
      difficulty: "intermediate",
      instructions: ["Squat cleanly and stand."],
    });
  });

  afterEach(async () => {
    await ActivitySession.deleteMany({});
  });

  afterAll(async () => {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    }
  });

  describe("Authentication & authorization enforcement", () => {
    it("rejects unauthenticated requests across all ActivitySession endpoints with 401", async () => {
      const fakeId = new mongoose.Types.ObjectId().toString();

      const responses = await Promise.all([
        request(app)
          .post("/api/activity-sessions/start")
          .send({ activitySlug: "walking" }),
        request(app)
          .post(`/api/activity-sessions/${fakeId}/complete`)
          .send({}),
        request(app).post(`/api/activity-sessions/${fakeId}/abandon`),
        request(app).post("/api/activity-sessions").send({
          activitySlug: "walking",
          startedAt: "2026-12-16T05:30:00.000Z",
          metrics: { durationSeconds: 1800 },
        }),
        request(app).get("/api/activity-sessions"),
        request(app).get(`/api/activity-sessions/${fakeId}`),
      ]);

      for (const res of responses) {
        expect(res.status).toBe(401);
        expect(res.body.success).toBe(false);
      }
    });
  });

  describe("Live session lifecycle: start, complete, abandon & snapshots", () => {
    it("starts an in_progress session with server-derived ownership/snapshots and rejects invalid slugs or spoofed fields", async () => {
      const { userId, token } = mintUserToken();

      const startRes = await request(app)
        .post("/api/activity-sessions/start")
        .set("Authorization", `Bearer ${token}`)
        .send({ activitySlug: "outdoor-running" });

      expect(startRes.status).toBe(201);
      expect(startRes.body.success).toBe(true);
      const session = startRes.body.data.session;
      expect(session).toMatchObject({
        userId,
        activitySlug: "outdoor-running",
        activityName: "Outdoor Running",
        activityType: "cardio",
        trackingProfile: "continuous_cardio",
        entryMode: "live",
        recordingSource: "manual",
        status: "in_progress",
        completedAt: null,
        abandonedAt: null,
        durationSeconds: null,
      });
      expect(typeof session.id).toBe("string");
      expect(session).not.toHaveProperty("_id");
      expect(session).not.toHaveProperty("__v");

      // Spoofed ownership, activityType, or trackingProfile rejected
      const spoofedRes = await request(app)
        .post("/api/activity-sessions/start")
        .set("Authorization", `Bearer ${token}`)
        .send({
          activitySlug: "walking",
          userId: new mongoose.Types.ObjectId().toString(),
          activityType: "mobility",
          trackingProfile: "timed_mobility",
        });
      expect(spoofedRes.status).toBe(400);

      // Unknown activity slug -> 404
      const unknownSlugRes = await request(app)
        .post("/api/activity-sessions/start")
        .set("Authorization", `Bearer ${token}`)
        .send({ activitySlug: "non-existent-activity" });
      expect(unknownSlugRes.status).toBe(404);

      // Inactive activity -> 400
      const inactiveRes = await request(app)
        .post("/api/activity-sessions/start")
        .set("Authorization", `Bearer ${token}`)
        .send({ activitySlug: "inactive-cardio-activity" });
      expect(inactiveRes.status).toBe(400);
    });

    it("preserves immutable session snapshots even if the underlying ActivityDefinition is renamed or deactivated", async () => {
      const { token } = mintUserToken();

      const tempDef = await ActivityDefinition.create({
        slug: "temporary-trail-run",
        name: "Temporary Trail Run",
        description: "Temporary fixture definition.",
        activityType: "cardio",
        isActive: true,
        trackingProfile: "continuous_cardio",
        supportedMetrics: ["duration", "distance"],
        inputMode: "manual",
      });

      const startRes = await request(app)
        .post("/api/activity-sessions/start")
        .set("Authorization", `Bearer ${token}`)
        .send({ activitySlug: "temporary-trail-run" });
      expect(startRes.status).toBe(201);
      const sessionId = startRes.body.data.session.id;

      // Rename & deactivate the catalogue definition afterward
      await ActivityDefinition.findByIdAndUpdate(tempDef._id, {
        $set: { name: "Renamed Archived Trail Run", isActive: false },
      });

      const fetchRes = await request(app)
        .get(`/api/activity-sessions/${sessionId}`)
        .set("Authorization", `Bearer ${token}`);

      expect(fetchRes.status).toBe(200);
      expect(fetchRes.body.data.session.activityName).toBe("Temporary Trail Run");
      expect(fetchRes.body.data.session.activitySlug).toBe("temporary-trail-run");
      expect(fetchRes.body.data.session.activityType).toBe("cardio");

      await ActivityDefinition.findByIdAndDelete(tempDef._id);
    });

    it("completes live walking and sprint-interval sessions, calculates server duration, and blocks duration spoofing or unsupported metrics", async () => {
      const { token } = mintUserToken();

      const walkStart = await request(app)
        .post("/api/activity-sessions/start")
        .set("Authorization", `Bearer ${token}`)
        .send({ activitySlug: "walking" });
      const walkId = walkStart.body.data.session.id;

      // Client cannot spoof elapsed duration on live completion
      const spoofDuration = await request(app)
        .post(`/api/activity-sessions/${walkId}/complete`)
        .set("Authorization", `Bearer ${token}`)
        .send({
          metrics: { durationSeconds: 9999, distanceMeters: 1000 },
        });
      expect(spoofDuration.status).toBe(400);

      // Client cannot submit unsupported elevationGainMeters for walking
      const unsupportedWalkMetric = await request(app)
        .post(`/api/activity-sessions/${walkId}/complete`)
        .set("Authorization", `Bearer ${token}`)
        .send({
          metrics: { elevationGainMeters: 150 },
        });
      expect(unsupportedWalkMetric.status).toBe(400);

      // Valid live walking completion
      const walkComplete = await request(app)
        .post(`/api/activity-sessions/${walkId}/complete`)
        .set("Authorization", `Bearer ${token}`)
        .send({
          metrics: { distanceMeters: 2400, steps: 3200 },
          notes: "Lunch walk",
        });

      expect(walkComplete.status).toBe(200);
      expect(walkComplete.body.data.session).toMatchObject({
        id: walkId,
        status: "completed",
        entryMode: "live",
        recordingSource: "manual",
        metrics: { distanceMeters: 2400, steps: 3200 },
        notes: "Lunch walk",
      });
      expect(walkComplete.body.data.session.durationSeconds).toBeGreaterThanOrEqual(1);
      expect(walkComplete.body.data.session.completedAt).toBeTruthy();
      expect(walkComplete.body.data.session.derivedMetrics).toBeDefined();

      // Sprint intervals completion requires interval details
      const sprintStart = await request(app)
        .post("/api/activity-sessions/start")
        .set("Authorization", `Bearer ${token}`)
        .send({ activitySlug: "sprint-intervals" });
      const sprintId = sprintStart.body.data.session.id;

      const missingIntervals = await request(app)
        .post(`/api/activity-sessions/${sprintId}/complete`)
        .set("Authorization", `Bearer ${token}`)
        .send({});
      expect(missingIntervals.status).toBe(400);

      const sprintComplete = await request(app)
        .post(`/api/activity-sessions/${sprintId}/complete`)
        .set("Authorization", `Bearer ${token}`)
        .send({
          intervals: [
            { sequence: 1, workDurationSeconds: 30, restDurationSeconds: 90 },
            { sequence: 2, workDurationSeconds: 30, restDurationSeconds: 90 },
          ],
          notes: "Track sprints",
        });

      expect(sprintComplete.status).toBe(200);
      expect(sprintComplete.body.data.session.intervals).toHaveLength(2);
      expect(sprintComplete.body.data.session.derivedMetrics).toMatchObject({
        intervalCount: 2,
        totalWorkDurationSeconds: 60,
        totalRestDurationSeconds: 180,
      });
    });

    it("abandons an in_progress session and excludes it from completed activity records", async () => {
      const { token } = mintUserToken();

      const startRes = await request(app)
        .post("/api/activity-sessions/start")
        .set("Authorization", `Bearer ${token}`)
        .send({ activitySlug: "circuit-training" });
      const sessionId = startRes.body.data.session.id;

      const abandonRes = await request(app)
        .post(`/api/activity-sessions/${sessionId}/abandon`)
        .set("Authorization", `Bearer ${token}`)
        .send({ notes: "Stopped early due to equipment conflict" });

      expect(abandonRes.status).toBe(200);
      expect(abandonRes.body.data.session).toMatchObject({
        id: sessionId,
        status: "abandoned",
        completedAt: null,
        durationSeconds: null,
        notes: "Stopped early due to equipment conflict",
      });
      expect(abandonRes.body.data.session.abandonedAt).toBeTruthy();

      const completedHistory = await request(app)
        .get("/api/activity-sessions?status=completed")
        .set("Authorization", `Bearer ${token}`);
      expect(completedHistory.status).toBe(200);
      expect(completedHistory.body.data.sessions).toHaveLength(0);
    });
  });

  describe("Manual historical activity logging", () => {
    it("creates a completed historical session and derives completedAt and derivedMetrics", async () => {
      const { userId, token } = mintUserToken();
      const pastStart = new Date(Date.now() - 3 * 3600 * 1000).toISOString();

      const res = await request(app)
        .post("/api/activity-sessions")
        .set("Authorization", `Bearer ${token}`)
        .send({
          activitySlug: "walking",
          startedAt: pastStart,
          metrics: {
            durationSeconds: 3600,
            distanceMeters: 5200,
            steps: 7100,
          },
          notes: "Morning walk",
        });

      expect(res.status).toBe(201);
      const session = res.body.data.session;
      expect(session).toMatchObject({
        userId,
        activitySlug: "walking",
        activityName: "Walking",
        activityType: "cardio",
        trackingProfile: "continuous_cardio",
        entryMode: "manual_log",
        recordingSource: "manual",
        status: "completed",
        durationSeconds: 3600,
        metrics: {
          distanceMeters: 5200,
          steps: 7100,
        },
        notes: "Morning walk",
      });
      expect(new Date(session.completedAt).getTime()).toBe(
        new Date(pastStart).getTime() + 3600 * 1000
      );
      expect(session.derivedMetrics).toMatchObject({
        averageSpeedMetersPerSecond: 1.44,
        averagePaceSecondsPerKm: 692.3,
      });
    });

    it("rejects future timestamps, impossible duration, spoofed status/source, and unsupported metrics", async () => {
      const { token } = mintUserToken();
      const futureStart = new Date(Date.now() + 60 * 60 * 1000).toISOString();
      const thirtyMinsAgo = new Date(Date.now() - 30 * 60 * 1000).toISOString();

      const badPayloads = [
        // Future startedAt
        {
          activitySlug: "walking",
          startedAt: futureStart,
          metrics: { durationSeconds: 1800 },
        },
        // startedAt + durationSeconds spills into future
        {
          activitySlug: "walking",
          startedAt: thirtyMinsAgo,
          metrics: { durationSeconds: 3600 },
        },
        // Unreasonable duration > 24h
        {
          activitySlug: "walking",
          startedAt: "2026-12-10T05:00:00.000Z",
          metrics: { durationSeconds: 90000 },
        },
        // Spoofed status
        {
          activitySlug: "walking",
          startedAt: "2026-12-15T05:00:00.000Z",
          status: "in_progress",
          metrics: { durationSeconds: 1800 },
        },
        // Spoofed device recording source
        {
          activitySlug: "walking",
          startedAt: "2026-12-15T05:00:00.000Z",
          recordingSource: "apple_healthkit",
          metrics: { durationSeconds: 1800 },
        },
        // Unsupported metric for outdoor-running (steps)
        {
          activitySlug: "outdoor-running",
          startedAt: "2026-12-15T05:00:00.000Z",
          metrics: { durationSeconds: 1800, steps: 4000 },
        },
        // Missing rounds on round_based_conditioning manual log
        {
          activitySlug: "circuit-training",
          startedAt: "2026-12-15T05:00:00.000Z",
          metrics: { durationSeconds: 1800 },
        },
      ];

      for (const body of badPayloads) {
        const res = await request(app)
          .post("/api/activity-sessions")
          .set("Authorization", `Bearer ${token}`)
          .send(body);
        expect(res.status).toBe(400);
      }
    });
  });

  describe("Ownership isolation, history filtering & pagination", () => {
    it("prevents cross-user access on GET, complete, and abandon with 404", async () => {
      const owner = mintUserToken();
      const other = mintUserToken();

      const startRes = await request(app)
        .post("/api/activity-sessions/start")
        .set("Authorization", `Bearer ${owner.token}`)
        .send({ activitySlug: "static-stretching" });
      const sessionId = startRes.body.data.session.id;

      const [otherGet, otherComplete, otherAbandon, otherList] =
        await Promise.all([
          request(app)
            .get(`/api/activity-sessions/${sessionId}`)
            .set("Authorization", `Bearer ${other.token}`),
          request(app)
            .post(`/api/activity-sessions/${sessionId}/complete`)
            .set("Authorization", `Bearer ${other.token}`)
            .send({}),
          request(app)
            .post(`/api/activity-sessions/${sessionId}/abandon`)
            .set("Authorization", `Bearer ${other.token}`),
          request(app)
            .get("/api/activity-sessions")
            .set("Authorization", `Bearer ${other.token}`),
        ]);

      expect(otherGet.status).toBe(404);
      expect(otherComplete.status).toBe(404);
      expect(otherAbandon.status).toBe(404);
      expect(otherList.status).toBe(200);
      expect(otherList.body.data.sessions).toHaveLength(0);
    });

    it("filters history by activityType, activitySlug, status, date range, and paginates stably", async () => {
      const { token } = mintUserToken();

      await request(app)
        .post("/api/activity-sessions")
        .set("Authorization", `Bearer ${token}`)
        .send({
          activitySlug: "walking",
          startedAt: "2026-12-10T07:00:00.000Z",
          metrics: { durationSeconds: 1800, steps: 3000 },
        });

      await request(app)
        .post("/api/activity-sessions")
        .set("Authorization", `Bearer ${token}`)
        .send({
          activitySlug: "outdoor-running",
          startedAt: "2026-12-12T07:00:00.000Z",
          metrics: { durationSeconds: 1500, distanceMeters: 4500 },
        });

      await request(app)
        .post("/api/activity-sessions")
        .set("Authorization", `Bearer ${token}`)
        .send({
          activitySlug: "static-stretching",
          startedAt: "2026-12-14T07:00:00.000Z",
          metrics: { durationSeconds: 600, perceivedExertion: 3 },
        });

      const liveStart = await request(app)
        .post("/api/activity-sessions/start")
        .set("Authorization", `Bearer ${token}`)
        .send({ activitySlug: "hiking" });
      await request(app)
        .post(`/api/activity-sessions/${liveStart.body.data.session.id}/abandon`)
        .set("Authorization", `Bearer ${token}`);

      // Default history sorted descending by startedAt
      const allRes = await request(app)
        .get("/api/activity-sessions")
        .set("Authorization", `Bearer ${token}`);
      expect(allRes.status).toBe(200);
      expect(allRes.body.data.total).toBe(4);
      expect(
        allRes.body.data.sessions.map((s: any) => s.activitySlug)
      ).toEqual(["hiking", "static-stretching", "outdoor-running", "walking"]);

      // Filter by activityType=mobility
      const mobilityRes = await request(app)
        .get("/api/activity-sessions?activityType=mobility")
        .set("Authorization", `Bearer ${token}`);
      expect(mobilityRes.status).toBe(200);
      expect(
        mobilityRes.body.data.sessions.map((s: any) => s.activitySlug)
      ).toEqual(["static-stretching"]);

      // Filter by activitySlug=outdoor-running
      const slugRes = await request(app)
        .get("/api/activity-sessions?activitySlug=outdoor-running")
        .set("Authorization", `Bearer ${token}`);
      expect(slugRes.status).toBe(200);
      expect(slugRes.body.data.total).toBe(1);

      // Date range + status filter
      const rangeRes = await request(app)
        .get(
          "/api/activity-sessions?status=completed&from=2026-12-11&to=2026-12-15"
        )
        .set("Authorization", `Bearer ${token}`);
      expect(rangeRes.status).toBe(200);
      expect(
        rangeRes.body.data.sessions.map((s: any) => s.activitySlug)
      ).toEqual(["static-stretching", "outdoor-running"]);

      // Pagination
      const page1 = await request(app)
        .get("/api/activity-sessions?page=1&limit=2")
        .set("Authorization", `Bearer ${token}`);
      const page2 = await request(app)
        .get("/api/activity-sessions?page=2&limit=2")
        .set("Authorization", `Bearer ${token}`);
      expect(page1.body.data.totalPages).toBe(2);
      expect(page1.body.data.sessions).toHaveLength(2);
      expect(page2.body.data.sessions).toHaveLength(2);
      expect(page1.body.data.sessions[1].id).not.toBe(
        page2.body.data.sessions[0].id
      );

      // Invalid query filters
      const badFromTo = await request(app)
        .get("/api/activity-sessions?from=2026-12-15&to=2026-12-10")
        .set("Authorization", `Bearer ${token}`);
      expect(badFromTo.status).toBe(400);

      const badId = await request(app)
        .get("/api/activity-sessions/not-an-object-id")
        .set("Authorization", `Bearer ${token}`);
      expect(badId.status).toBe(400);
    });
  });

  describe("Concurrency & lifecycle transition integrity", () => {
    it("prevents duplicate completion and resolves simultaneous completion attempts atomically", async () => {
      const { token } = mintUserToken();

      const start1 = await request(app)
        .post("/api/activity-sessions/start")
        .set("Authorization", `Bearer ${token}`)
        .send({ activitySlug: "static-stretching" });
      const id1 = start1.body.data.session.id;

      // Simultaneous concurrent completions
      const [r1, r2] = await Promise.all([
        request(app)
          .post(`/api/activity-sessions/${id1}/complete`)
          .set("Authorization", `Bearer ${token}`)
          .send({ metrics: { perceivedExertion: 3 } }),
        request(app)
          .post(`/api/activity-sessions/${id1}/complete`)
          .set("Authorization", `Bearer ${token}`)
          .send({ metrics: { perceivedExertion: 4 } }),
      ]);

      const statuses = [r1.status, r2.status].sort((a, b) => a - b);
      expect(statuses).toEqual([200, 409]);

      // Sequential duplicate completion after completion -> 409
      const dupComplete = await request(app)
        .post(`/api/activity-sessions/${id1}/complete`)
        .set("Authorization", `Bearer ${token}`)
        .send({ metrics: { perceivedExertion: 5 } });
      expect(dupComplete.status).toBe(409);

      // Abandon after completion -> 409
      const abandonAfterComplete = await request(app)
        .post(`/api/activity-sessions/${id1}/abandon`)
        .set("Authorization", `Bearer ${token}`);
      expect(abandonAfterComplete.status).toBe(409);
    });

    it("prevents completion after abandonment and handles concurrent complete/abandon race cleanly", async () => {
      const { token } = mintUserToken();

      const start1 = await request(app)
        .post("/api/activity-sessions/start")
        .set("Authorization", `Bearer ${token}`)
        .send({ activitySlug: "walking" });
      const id1 = start1.body.data.session.id;

      const abandonRes = await request(app)
        .post(`/api/activity-sessions/${id1}/abandon`)
        .set("Authorization", `Bearer ${token}`);
      expect(abandonRes.status).toBe(200);

      const completeAfterAbandon = await request(app)
        .post(`/api/activity-sessions/${id1}/complete`)
        .set("Authorization", `Bearer ${token}`)
        .send({ metrics: { distanceMeters: 1000 } });
      expect(completeAfterAbandon.status).toBe(409);

      const dupAbandon = await request(app)
        .post(`/api/activity-sessions/${id1}/abandon`)
        .set("Authorization", `Bearer ${token}`);
      expect(dupAbandon.status).toBe(409);

      // Concurrent complete vs abandon race
      const start2 = await request(app)
        .post("/api/activity-sessions/start")
        .set("Authorization", `Bearer ${token}`)
        .send({ activitySlug: "walking" });
      const id2 = start2.body.data.session.id;

      const [cRes, aRes] = await Promise.all([
        request(app)
          .post(`/api/activity-sessions/${id2}/complete`)
          .set("Authorization", `Bearer ${token}`)
          .send({ metrics: { steps: 1000 } }),
        request(app)
          .post(`/api/activity-sessions/${id2}/abandon`)
          .set("Authorization", `Bearer ${token}`),
      ]);

      expect([cRes.status, aRes.status].sort((a, b) => a - b)).toEqual([200, 409]);
    });
  });

  describe("Regression checks for Exercise & ActivityDefinition endpoints", () => {
    it("leaves GET /api/exercises and GET /api/activities unaffected", async () => {
      const { token } = mintUserToken();

      const [exRes, actRes] = await Promise.all([
        request(app).get("/api/exercises?bodyPart=legs"),
        request(app)
          .get("/api/activities?activityType=cardio")
          .set("Authorization", `Bearer ${token}`),
      ]);

      expect(exRes.status).toBe(200);
      expect(exRes.body.data.exercises.map((e: any) => e.name)).toEqual([
        "Barbell Back Squat",
      ]);

      expect(actRes.status).toBe(200);
      expect(actRes.body.data.total).toBe(12);
    });
  });
});
