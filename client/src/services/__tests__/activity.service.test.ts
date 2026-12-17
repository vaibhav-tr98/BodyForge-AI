import { api } from "../api";
import {
  buildActivityQueryKey,
  buildActivitySearchParams,
  getActivities,
  getActivitiesByTrackingProfile,
  getActivitiesByType,
  searchActivities,
} from "../activity.service";
import {
  ACTIVITY_SESSION_QUERY_KEYS,
  abandonActivitySession,
  buildActivitySessionHistoryParams,
  completeActivitySession,
  createManualActivitySession,
  getActivitySessionById,
  getActivitySessions,
  getInProgressActivitySessions,
  startActivitySession,
} from "../activitySession.service";

jest.mock("../api", () => ({
  api: {
    get: jest.fn(),
    post: jest.fn(),
  },
}));

const mockedApi = api as unknown as {
  get: jest.Mock;
  post: jest.Mock;
};

describe("activity.service & activitySession.service", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe("Activity catalogue service", () => {
    it("serializes search, activityType, trackingProfile, and pagination params cleanly", () => {
      const sp = buildActivitySearchParams({
        activityType: "cardio",
        trackingProfile: "interval_cardio",
        q: "  sprint ",
        page: 2,
        limit: 12,
      });

      expect(sp.toString()).toBe(
        "activityType=cardio&trackingProfile=interval_cardio&q=sprint&page=2&limit=12"
      );

      const blankSp = buildActivitySearchParams({
        activityType: "",
        trackingProfile: "",
        q: "   ",
      });
      expect(blankSp.toString()).toBe("");
    });

    it("builds distinct React Query keys across filter dimensions", () => {
      const k1 = buildActivityQueryKey({ activityType: "cardio", q: "run" });
      const k2 = buildActivityQueryKey({ activityType: "mobility", q: "run" });
      const k3 = buildActivityQueryKey({
        activityType: "cardio",
        trackingProfile: "interval_cardio",
        q: "run",
      });

      expect(k1).not.toEqual(k2);
      expect(k1).not.toEqual(k3);
    });

    it("fetches catalogue endpoints and propagates errors cleanly", async () => {
      const mockCatalog = {
        activities: [{ id: "1", slug: "walking", name: "Walking" }],
        total: 1,
        page: 1,
        limit: 20,
        totalPages: 1,
      };
      mockedApi.get.mockResolvedValue({ data: { success: true, data: mockCatalog } });

      const all = await getActivities();
      expect(mockedApi.get).toHaveBeenCalledWith("/api/activities");
      expect(all.total).toBe(1);

      await searchActivities("running", { activityType: "cardio" });
      expect(mockedApi.get).toHaveBeenCalledWith(
        "/api/activities?activityType=cardio&q=running"
      );

      await getActivitiesByType("mobility");
      expect(mockedApi.get).toHaveBeenCalledWith(
        "/api/activities?activityType=mobility"
      );

      await getActivitiesByTrackingProfile("round_based_conditioning");
      expect(mockedApi.get).toHaveBeenCalledWith(
        "/api/activities?trackingProfile=round_based_conditioning"
      );

      mockedApi.get.mockResolvedValueOnce({
        data: { success: false, message: "Catalogue unavailable" },
      });
      await expect(getActivities()).rejects.toThrow("Catalogue unavailable");
    });
  });

  describe("Activity session service", () => {
    it("starts, completes (stripping durationSeconds), abandons, and manually logs sessions", async () => {
      const sampleSession = {
        id: "sess-1",
        activitySlug: "walking",
        status: "in_progress",
      };

      mockedApi.post.mockResolvedValueOnce({
        data: { success: true, data: { session: sampleSession } },
      });
      const started = await startActivitySession({ activitySlug: "walking" });
      expect(mockedApi.post).toHaveBeenCalledWith(
        "/api/activity-sessions/start",
        { activitySlug: "walking" }
      );
      expect(started.id).toBe("sess-1");

      // Live completion must never submit durationSeconds even if passed via cast
      mockedApi.post.mockResolvedValueOnce({
        data: {
          success: true,
          data: { session: { ...sampleSession, status: "completed", durationSeconds: 95 } },
        },
      });
      await completeActivitySession("sess-1", {
        metrics: {
          distanceMeters: 1200,
          steps: 1600,
          durationSeconds: 9999,
        } as unknown as Record<string, number>,
        notes: "  Quick walk  ",
      });
      expect(mockedApi.post).toHaveBeenCalledWith(
        "/api/activity-sessions/sess-1/complete",
        {
          metrics: { distanceMeters: 1200, steps: 1600 },
          notes: "Quick walk",
        }
      );

      mockedApi.post.mockResolvedValueOnce({
        data: {
          success: true,
          data: { session: { ...sampleSession, status: "abandoned" } },
        },
      });
      await abandonActivitySession("sess-1", { notes: " Stopped early " });
      expect(mockedApi.post).toHaveBeenCalledWith(
        "/api/activity-sessions/sess-1/abandon",
        { notes: "Stopped early" }
      );

      const manualPayload = {
        activitySlug: "walking",
        startedAt: "2026-12-17T05:30:00.000Z",
        metrics: {
          durationSeconds: 3600,
          distanceMeters: 5200,
          steps: 7100,
        },
        notes: "Morning walk",
      };
      mockedApi.post.mockResolvedValueOnce({
        data: {
          success: true,
          data: { session: { id: "sess-2", status: "completed" } },
        },
      });
      const logged = await createManualActivitySession(manualPayload);
      expect(mockedApi.post).toHaveBeenCalledWith(
        "/api/activity-sessions",
        manualPayload
      );
      expect(logged.id).toBe("sess-2");
    });

    it("serializes history filters, loads in_progress sessions, fetches details, and handles errors", async () => {
      const sp = buildActivitySessionHistoryParams({
        activityType: "cardio",
        activitySlug: "outdoor-running",
        status: "completed",
        from: "2026-12-01",
        to: "2026-12-17",
        page: 2,
        limit: 10,
      });
      expect(sp.toString()).toBe(
        "activityType=cardio&activitySlug=outdoor-running&status=completed&from=2026-12-01&to=2026-12-17&page=2&limit=10"
      );

      expect(ACTIVITY_SESSION_QUERY_KEYS.inProgress()).toEqual([
        "activitySessions",
        "inProgress",
      ]);

      mockedApi.get.mockResolvedValueOnce({
        data: {
          success: true,
          data: { sessions: [], total: 0, page: 1, limit: 10, totalPages: 0 },
        },
      });
      await getActivitySessions({ status: "completed", page: 1, limit: 10 });
      expect(mockedApi.get).toHaveBeenCalledWith(
        "/api/activity-sessions?status=completed&page=1&limit=10"
      );

      mockedApi.get.mockResolvedValueOnce({
        data: {
          success: true,
          data: { sessions: [], total: 0, page: 1, limit: 50, totalPages: 0 },
        },
      });
      await getInProgressActivitySessions();
      expect(mockedApi.get).toHaveBeenCalledWith(
        "/api/activity-sessions?status=in_progress&page=1&limit=50"
      );

      mockedApi.get.mockResolvedValueOnce({
        data: { success: true, data: { session: { id: "sess-99" } } },
      });
      const detail = await getActivitySessionById("sess-99");
      expect(mockedApi.get).toHaveBeenCalledWith("/api/activity-sessions/sess-99");
      expect(detail.id).toBe("sess-99");

      mockedApi.get.mockRejectedValueOnce(new Error("Network error"));
      await expect(getActivitySessionById("sess-99")).rejects.toThrow(
        "Network error"
      );
    });
  });
});
