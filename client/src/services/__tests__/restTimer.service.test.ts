import {
  REST_TIMER_NOTIFICATION_CHANNEL_ID,
  REST_TIMER_NOTIFICATION_ID,
  REST_TIMER_NOTIFICATION_TITLE,
  REST_TIMER_PRESETS,
  cancelRestTimerNotification,
  checkNotificationCapabilities,
  clampRestTimerDuration,
  clearRestTimerState,
  loadRestTimerState,
  parsePersistedRestTimerState,
  reconcileRestTimerNotification,
  reconcileRestTimerState,
  saveRestTimerState,
  scheduleRestTimerNotification,
  setLocalNotificationsAdapterForTesting,
  type LocalNotificationsAdapter,
  type PendingNotificationSummary,
} from "../restTimer.service";

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (key: string) => store.get(key) ?? null,
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    removeItem: (key: string) => {
      store.delete(key);
    },
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
  };
}

function createMockNotificationsAdapter(overrides?: Partial<LocalNotificationsAdapter>) {
  let pending: PendingNotificationSummary[] = [];
  const adapter: LocalNotificationsAdapter = {
    isNative: () => true,
    isAndroid: () => true,
    checkPermissions: jest.fn(async () => ({ display: "granted" as const })),
    requestPermissions: jest.fn(async () => ({ display: "granted" as const })),
    checkExactNotificationSetting: jest.fn(async () => ({ exact_alarm: "granted" as const })),
    changeExactNotificationSetting: jest.fn(async () => ({ exact_alarm: "granted" as const })),
    createChannel: jest.fn(async () => undefined),
    schedule: jest.fn(async (params) => {
      pending = [{ id: params.id, atMs: params.at.getTime() }];
      return {};
    }),
    cancel: jest.fn(async (id) => {
      pending = pending.filter((p) => p.id !== id);
    }),
    getPending: jest.fn(async () => pending),
    ...overrides,
  };
  return { adapter, setPending: (next: PendingNotificationSummary[]) => { pending = next; } };
}

describe("restTimer.service — Persistence, Recovery & Native Notifications", () => {
  const originalWindow = (globalThis as { window?: unknown }).window;

  beforeEach(() => {
    const localStorage = createMemoryStorage();
    (globalThis as { window?: unknown }).window = { localStorage };
    setLocalNotificationsAdapterForTesting(null);
  });

  afterEach(() => {
    setLocalNotificationsAdapterForTesting(null);
    if (originalWindow !== undefined) {
      (globalThis as { window?: unknown }).window = originalWindow;
    } else {
      delete (globalThis as { window?: unknown }).window;
    }
  });

  describe("persistence and absolute timestamp recovery", () => {
    it("persists and restores a running timer based on absolute endAt timestamp", () => {
      const now = 1_700_000_000_000;
      saveRestTimerState({
        version: 1,
        sessionId: "sess-1",
        status: "running",
        defaultSeconds: 90,
        endAt: now + 60_000,
        remainingSeconds: 60,
        updatedAt: now,
        notificationScheduled: true,
        notificationMode: "exact",
      });

      const restored = loadRestTimerState("sess-1", 90, now + 25_000);
      expect(restored.expired).toBe(false);
      expect(restored.state.status).toBe("running");
      expect(restored.state.remainingSeconds).toBe(35);
      expect(restored.state.endAt).toBe(now + 60_000);
    });

    it("expires a running timer cleanly to 00:00 completed without restarting when endAt has passed", () => {
      const now = 1_700_000_000_000;
      const result = reconcileRestTimerState(
        {
          version: 1,
          sessionId: "sess-1",
          status: "running",
          defaultSeconds: 90,
          endAt: now - 5_000,
          remainingSeconds: 20,
          updatedAt: now - 25_000,
          notificationScheduled: true,
          notificationMode: "exact",
        },
        now
      );

      expect(result.expired).toBe(true);
      expect(result.state.status).toBe("completed");
      expect(result.state.remainingSeconds).toBe(0);
      expect(result.state.endAt).toBeNull();
      expect(result.state.notificationScheduled).toBe(false);
    });

    it("preserves paused remainingSeconds untouched across reload", () => {
      const now = 1_700_000_000_000;
      saveRestTimerState({
        version: 1,
        sessionId: "sess-1",
        status: "paused",
        defaultSeconds: 90,
        endAt: null,
        remainingSeconds: 42,
        updatedAt: now,
        notificationScheduled: false,
        notificationMode: "none",
      });

      const restored = loadRestTimerState("sess-1", 90, now + 120_000);
      expect(restored.expired).toBe(false);
      expect(restored.state.status).toBe("paused");
      expect(restored.state.remainingSeconds).toBe(42);
    });

    it("safely rejects malformed, wrong-version, or wrong-session persisted state", () => {
      expect(parsePersistedRestTimerState("{not-json", "sess-1")).toBeNull();
      expect(
        parsePersistedRestTimerState(
          JSON.stringify({ version: 99, sessionId: "sess-1", status: "running", defaultSeconds: 90, remainingSeconds: 50, endAt: 123 }),
          "sess-1"
        )
      ).toBeNull();
      expect(
        parsePersistedRestTimerState(
          JSON.stringify({ version: 1, sessionId: "other-session", status: "running", defaultSeconds: 90, remainingSeconds: 50, endAt: 123 }),
          "sess-1"
        )
      ).toBeNull();

      (globalThis.window as { localStorage: Storage }).localStorage.setItem(
        "bodyforge:rest-timer:v1:sess-1",
        "corrupted"
      );
      const fallback = loadRestTimerState("sess-1", 90, 1_000);
      expect(fallback.state.status).toBe("idle");
      expect(fallback.state.remainingSeconds).toBe(90);

      clearRestTimerState("sess-1");
    });
  });

  describe("native local notifications and permission safeguards", () => {
    it("schedules exact notification with reserved ID and channel when notification and exact alarm permissions are granted", async () => {
      const { adapter } = createMockNotificationsAdapter();
      setLocalNotificationsAdapterForTesting(adapter);

      const endAt = Date.now() + 90_000;
      const res = await scheduleRestTimerNotification(endAt, "sess-1");

      expect(res.scheduled).toBe(true);
      expect(res.mode).toBe("exact");
      expect(adapter.createChannel).toHaveBeenCalledTimes(1);
      expect(adapter.cancel).toHaveBeenCalledWith(REST_TIMER_NOTIFICATION_ID);
      expect(adapter.schedule).toHaveBeenCalledWith(
        expect.objectContaining({
          id: REST_TIMER_NOTIFICATION_ID,
          title: REST_TIMER_NOTIFICATION_TITLE,
          channelId: REST_TIMER_NOTIFICATION_CHANNEL_ID,
          smallIcon: "ic_stat_rest_timer",
          isExactNotification: true,
        })
      );
    });

    it("falls back explicitly to inexact scheduling (isExactNotification: false) without opening system settings when exact alarm is denied", async () => {
      const { adapter } = createMockNotificationsAdapter({
        checkExactNotificationSetting: jest.fn(async () => ({ exact_alarm: "denied" as const })),
      });
      setLocalNotificationsAdapterForTesting(adapter);

      const res = await scheduleRestTimerNotification(Date.now() + 60_000, "sess-1");

      expect(res.scheduled).toBe(true);
      expect(res.mode).toBe("inexact");
      expect(adapter.changeExactNotificationSetting).not.toHaveBeenCalled();
      expect(adapter.schedule).toHaveBeenCalledWith(
        expect.objectContaining({
          isExactNotification: false,
        })
      );
    });

    it("never prompts when requestPermissionIfNeeded is false and gracefully skips scheduling when denied", async () => {
      const promptMock = createMockNotificationsAdapter({
        checkPermissions: jest.fn(async () => ({ display: "prompt" as const })),
      });
      setLocalNotificationsAdapterForTesting(promptMock.adapter);

      const resPrompt = await scheduleRestTimerNotification(Date.now() + 60_000, "sess-1", {
        requestPermissionIfNeeded: false,
      });
      expect(resPrompt.scheduled).toBe(false);
      expect(promptMock.adapter.requestPermissions).not.toHaveBeenCalled();
      expect(promptMock.adapter.schedule).not.toHaveBeenCalled();

      const deniedMock = createMockNotificationsAdapter({
        checkPermissions: jest.fn(async () => ({ display: "denied" as const })),
      });
      setLocalNotificationsAdapterForTesting(deniedMock.adapter);

      const resDenied = await scheduleRestTimerNotification(Date.now() + 60_000, "sess-1", {
        requestPermissionIfNeeded: true,
      });
      expect(resDenied.scheduled).toBe(false);
      expect(resDenied.mode).toBe("none");
      expect(deniedMock.adapter.schedule).not.toHaveBeenCalled();
    });

    it("requests notification permission only on explicit user interaction when status is prompt", async () => {
      let currentPerm: "prompt" | "granted" = "prompt";
      const { adapter } = createMockNotificationsAdapter({
        checkPermissions: jest.fn(async () => ({ display: currentPerm })),
        requestPermissions: jest.fn(async () => {
          currentPerm = "granted";
          return { display: "granted" as const };
        }),
      });
      setLocalNotificationsAdapterForTesting(adapter);

      const res = await scheduleRestTimerNotification(Date.now() + 60_000, "sess-1", {
        requestPermissionIfNeeded: true,
      });
      expect(adapter.requestPermissions).toHaveBeenCalledTimes(1);
      expect(res.scheduled).toBe(true);
    });

    it("returns unsupported cleanly on web/PWA without invoking native notification APIs", async () => {
      const { adapter } = createMockNotificationsAdapter({ isNative: () => false });
      setLocalNotificationsAdapterForTesting(adapter);

      expect(await checkNotificationCapabilities()).toEqual({
        supported: false,
        permission: "unsupported",
        exactAlarm: "unsupported",
        channelReady: false,
        schedulingMode: "unavailable",
      });
      const res = await scheduleRestTimerNotification(Date.now() + 60_000, "sess-1", {
        requestPermissionIfNeeded: true,
      });
      expect(res.scheduled).toBe(false);
      await cancelRestTimerNotification();
      expect(adapter.schedule).not.toHaveBeenCalled();
      expect(adapter.cancel).not.toHaveBeenCalled();
    });

    it("reconciles pending notifications without duplicating matching alarms and cancels stale ones", async () => {
      const now = Date.now();
      const targetEndAt = now + 45_000;
      const { adapter, setPending } = createMockNotificationsAdapter();
      setLocalNotificationsAdapterForTesting(adapter);

      // Matching pending notification -> no duplicate reschedule
      setPending([{ id: REST_TIMER_NOTIFICATION_ID, atMs: targetEndAt }]);
      const matched = await reconcileRestTimerNotification(
        {
          version: 1,
          sessionId: "sess-1",
          status: "running",
          defaultSeconds: 90,
          endAt: targetEndAt,
          remainingSeconds: 45,
          updatedAt: now,
          notificationScheduled: true,
          notificationMode: "exact",
        },
        now
      );
      expect(matched.scheduled).toBe(true);
      expect(adapter.schedule).not.toHaveBeenCalled();

      // Missing pending notification -> reschedules without prompting
      setPending([]);
      await reconcileRestTimerNotification(
        {
          version: 1,
          sessionId: "sess-1",
          status: "running",
          defaultSeconds: 90,
          endAt: targetEndAt,
          remainingSeconds: 45,
          updatedAt: now,
          notificationScheduled: true,
          notificationMode: "exact",
        },
        now
      );
      expect(adapter.schedule).toHaveBeenCalledTimes(1);

      // Completed/stopped timer with leftover pending notification -> cancels it
      setPending([{ id: REST_TIMER_NOTIFICATION_ID, atMs: targetEndAt }]);
      await reconcileRestTimerNotification(
        {
          version: 1,
          sessionId: "sess-1",
          status: "completed",
          defaultSeconds: 90,
          endAt: null,
          remainingSeconds: 0,
          updatedAt: now,
          notificationScheduled: false,
          notificationMode: "none",
        },
        now
      );
      expect(adapter.cancel).toHaveBeenCalledWith(REST_TIMER_NOTIFICATION_ID);
    });

    it("exports standard 60/90/120 presets and clamps custom durations to 10-600 seconds", () => {
      expect(REST_TIMER_PRESETS).toEqual([60, 90, 120]);
      expect(clampRestTimerDuration(5)).toBe(10);
      expect(clampRestTimerDuration(900)).toBe(600);
      expect(clampRestTimerDuration(75.4)).toBe(75);
      expect(clampRestTimerDuration(Number.NaN)).toBe(90);
      expect(clampRestTimerDuration(0)).toBe(90);
    });
  });
});
