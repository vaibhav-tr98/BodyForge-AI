import type { PermissionState } from "@capacitor/core";
import { getAppPlatform, isAndroidNative, isNativePlatform } from "../utils/platform";

export const REST_TIMER_STORAGE_PREFIX = "bodyforge:rest-timer:v1:";
export const REST_TIMER_STATE_VERSION = 1;
export const REST_TIMER_DEFAULT_SECONDS = 90;
export const REST_TIMER_PRESETS = [60, 90, 120] as const;
export const REST_TIMER_MIN_SECONDS = 10;
export const REST_TIMER_MAX_SECONDS = 600;

export function clampRestTimerDuration(seconds: number): number {
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return REST_TIMER_DEFAULT_SECONDS;
  }
  return Math.min(REST_TIMER_MAX_SECONDS, Math.max(REST_TIMER_MIN_SECONDS, Math.round(seconds)));
}

export const REST_TIMER_NOTIFICATION_CHANNEL_ID = "workout-rest-timer";
export const REST_TIMER_NOTIFICATION_ID = 910001;
export const REST_TIMER_NOTIFICATION_TITLE = "BodyForge AI — Rest Complete";
export const REST_TIMER_NOTIFICATION_BODY =
  "Your rest period is over. Ready for your next set?";
export const REST_TIMER_SMALL_ICON = "ic_stat_rest_timer";
export const REST_TIMER_ICON_COLOR = "#0891B2";

export type RestTimerStatus = "idle" | "running" | "paused" | "completed";
export type RestTimerNotificationMode = "exact" | "inexact" | "none";

export interface PersistedRestTimerState {
  version: typeof REST_TIMER_STATE_VERSION;
  sessionId: string;
  status: RestTimerStatus;
  defaultSeconds: number;
  endAt: number | null;
  remainingSeconds: number;
  updatedAt: number;
  notificationScheduled: boolean;
  notificationMode: RestTimerNotificationMode;
}

export interface NotificationCapabilityState {
  supported: boolean;
  permission: PermissionState | "unsupported";
  exactAlarm: PermissionState | "unsupported";
  channelReady: boolean;
  schedulingMode: "exact" | "inexact" | "unavailable";
}

export interface ScheduleRestNotificationResult {
  scheduled: boolean;
  mode: RestTimerNotificationMode;
  capability: NotificationCapabilityState;
  warning?: string;
}

export interface PendingNotificationSummary {
  id: number;
  atMs: number | null;
}

export interface LocalNotificationsAdapter {
  isNative: () => boolean;
  isAndroid: () => boolean;
  checkPermissions: () => Promise<{ display: PermissionState }>;
  requestPermissions: () => Promise<{ display: PermissionState }>;
  checkExactNotificationSetting: () => Promise<{ exact_alarm: PermissionState }>;
  changeExactNotificationSetting: () => Promise<{ exact_alarm: PermissionState }>;
  createChannel: () => Promise<void>;
  schedule: (params: {
    id: number;
    title: string;
    body: string;
    at: Date;
    channelId: string;
    smallIcon: string;
    iconColor: string;
    isExactNotification: boolean;
    extra: Record<string, unknown>;
  }) => Promise<{ warning?: { code: string; message: string } }>;
  cancel: (id: number) => Promise<void>;
  getPending: () => Promise<PendingNotificationSummary[]>;
}

const defaultNotificationsAdapter: LocalNotificationsAdapter = {
  isNative: () => isNativePlatform(),
  isAndroid: () => isAndroidNative(),
  async checkPermissions() {
    const { LocalNotifications } = await import("@capacitor/local-notifications");
    return LocalNotifications.checkPermissions();
  },
  async requestPermissions() {
    const { LocalNotifications } = await import("@capacitor/local-notifications");
    return LocalNotifications.requestPermissions();
  },
  async checkExactNotificationSetting() {
    const { LocalNotifications } = await import("@capacitor/local-notifications");
    return LocalNotifications.checkExactNotificationSetting();
  },
  async changeExactNotificationSetting() {
    const { LocalNotifications } = await import("@capacitor/local-notifications");
    return LocalNotifications.changeExactNotificationSetting();
  },
  async createChannel() {
    const { LocalNotifications } = await import("@capacitor/local-notifications");
    await LocalNotifications.createChannel({
      id: REST_TIMER_NOTIFICATION_CHANNEL_ID,
      name: "Workout Rest Timer",
      description: "Alerts when your workout rest period finishes.",
      importance: 4,
      visibility: 1,
      vibration: true,
    });
  },
  async schedule(params) {
    const { LocalNotifications } = await import("@capacitor/local-notifications");
    // Deliberately omit `allowWhileIdle` because Android rate-limits Doze wakeups (~1 per 9 min/app),
    // and pass explicit `isExactNotification` so v8.3+ never silently opens system settings.
    const result = await LocalNotifications.schedule({
      notifications: [
        {
          id: params.id,
          title: params.title,
          body: params.body,
          channelId: params.channelId,
          smallIcon: params.smallIcon,
          iconColor: params.iconColor,
          schedule: { at: params.at },
          autoCancel: true,
          foreground: true,
          isExactNotification: params.isExactNotification,
          extra: params.extra,
        },
      ],
    });
    return { warning: result.warning };
  },
  async cancel(id) {
    const { LocalNotifications } = await import("@capacitor/local-notifications");
    await LocalNotifications.cancel({ notifications: [{ id }] });
  },
  async getPending() {
    const { LocalNotifications } = await import("@capacitor/local-notifications");
    const pending = await LocalNotifications.getPending();
    return pending.notifications.map((n) => ({
      id: n.id,
      atMs: n.schedule?.at ? new Date(n.schedule.at).getTime() : null,
    }));
  },
};

let activeAdapter: LocalNotificationsAdapter = defaultNotificationsAdapter;
let channelInitialized = false;

export function setLocalNotificationsAdapterForTesting(
  adapter: LocalNotificationsAdapter | null
): void {
  activeAdapter = adapter ?? defaultNotificationsAdapter;
  channelInitialized = false;
}

export function getRestTimerStorageKey(sessionId: string): string {
  return `${REST_TIMER_STORAGE_PREFIX}${sessionId}`;
}

export function computeRemainingSeconds(
  endAt: number | null,
  nowMs: number = Date.now()
): number {
  if (endAt === null || !Number.isFinite(endAt)) return 0;
  return Math.max(0, Math.ceil((endAt - nowMs) / 1000));
}

export function createIdleRestTimerState(
  sessionId: string,
  defaultSeconds: number = REST_TIMER_DEFAULT_SECONDS,
  nowMs: number = Date.now()
): PersistedRestTimerState {
  const safeDefault =
    Number.isFinite(defaultSeconds) && defaultSeconds > 0
      ? Math.round(defaultSeconds)
      : REST_TIMER_DEFAULT_SECONDS;
  return {
    version: REST_TIMER_STATE_VERSION,
    sessionId,
    status: "idle",
    defaultSeconds: safeDefault,
    endAt: null,
    remainingSeconds: safeDefault,
    updatedAt: nowMs,
    notificationScheduled: false,
    notificationMode: "none",
  };
}

const VALID_STATUSES = new Set<RestTimerStatus>(["idle", "running", "paused", "completed"]);
const VALID_NOTIFICATION_MODES = new Set<RestTimerNotificationMode>(["exact", "inexact", "none"]);

export function parsePersistedRestTimerState(
  raw: string | null,
  expectedSessionId: string
): PersistedRestTimerState | null {
  if (!raw || !expectedSessionId) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<PersistedRestTimerState> | null;
    if (!parsed || typeof parsed !== "object") return null;
    if (parsed.version !== REST_TIMER_STATE_VERSION) return null;
    if (parsed.sessionId !== expectedSessionId) return null;
    if (!parsed.status || !VALID_STATUSES.has(parsed.status)) return null;
    if (
      typeof parsed.defaultSeconds !== "number" ||
      !Number.isFinite(parsed.defaultSeconds) ||
      parsed.defaultSeconds <= 0
    ) {
      return null;
    }
    if (
      typeof parsed.remainingSeconds !== "number" ||
      !Number.isFinite(parsed.remainingSeconds) ||
      parsed.remainingSeconds < 0
    ) {
      return null;
    }
    if (parsed.endAt !== null && (typeof parsed.endAt !== "number" || !Number.isFinite(parsed.endAt))) {
      return null;
    }
    const updatedAt =
      typeof parsed.updatedAt === "number" && Number.isFinite(parsed.updatedAt)
        ? parsed.updatedAt
        : Date.now();
    const notificationMode =
      parsed.notificationMode && VALID_NOTIFICATION_MODES.has(parsed.notificationMode)
        ? parsed.notificationMode
        : "none";

    return {
      version: REST_TIMER_STATE_VERSION,
      sessionId: expectedSessionId,
      status: parsed.status,
      defaultSeconds: Math.round(parsed.defaultSeconds),
      endAt: parsed.endAt,
      remainingSeconds: Math.round(parsed.remainingSeconds),
      updatedAt,
      notificationScheduled: Boolean(parsed.notificationScheduled),
      notificationMode,
    };
  } catch {
    return null;
  }
}

export function reconcileRestTimerState(
  state: PersistedRestTimerState,
  nowMs: number = Date.now()
): { state: PersistedRestTimerState; expired: boolean } {
  if (state.status === "running") {
    if (state.endAt === null || !Number.isFinite(state.endAt)) {
      return {
        state: createIdleRestTimerState(state.sessionId, state.defaultSeconds, nowMs),
        expired: false,
      };
    }

    const remaining = computeRemainingSeconds(state.endAt, nowMs);
    if (remaining <= 0) {
      return {
        state: {
          ...state,
          status: "completed",
          endAt: null,
          remainingSeconds: 0,
          notificationScheduled: false,
          notificationMode: "none",
          updatedAt: nowMs,
        },
        expired: true,
      };
    }

    return {
      state: {
        ...state,
        remainingSeconds: remaining,
      },
      expired: false,
    };
  }

  return {
    state: {
      ...state,
      endAt: null,
      remainingSeconds: Math.max(0, Math.round(state.remainingSeconds)),
    },
    expired: false,
  };
}

function getSafeStorage(): Storage | null {
  try {
    if (typeof window === "undefined" || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

export function loadRestTimerState(
  sessionId: string,
  defaultSeconds: number = REST_TIMER_DEFAULT_SECONDS,
  nowMs: number = Date.now()
): { state: PersistedRestTimerState; expired: boolean } {
  const storage = getSafeStorage();
  if (!storage || !sessionId) {
    return {
      state: createIdleRestTimerState(sessionId, defaultSeconds, nowMs),
      expired: false,
    };
  }

  try {
    const key = getRestTimerStorageKey(sessionId);
    const raw = storage.getItem(key);
    const parsed = parsePersistedRestTimerState(raw, sessionId);
    if (!parsed) {
      if (raw !== null) {
        storage.removeItem(key);
      }
      return {
        state: createIdleRestTimerState(sessionId, defaultSeconds, nowMs),
        expired: false,
      };
    }
    return reconcileRestTimerState(parsed, nowMs);
  } catch {
    return {
      state: createIdleRestTimerState(sessionId, defaultSeconds, nowMs),
      expired: false,
    };
  }
}

export function saveRestTimerState(state: PersistedRestTimerState): void {
  const storage = getSafeStorage();
  if (!storage || !state.sessionId) return;
  try {
    storage.setItem(getRestTimerStorageKey(state.sessionId), JSON.stringify(state));
  } catch {
    // Ignore storage quota/access errors; timer continues in memory.
  }
}

export function clearRestTimerState(sessionId: string): void {
  const storage = getSafeStorage();
  if (!storage || !sessionId) return;
  try {
    storage.removeItem(getRestTimerStorageKey(sessionId));
  } catch {
    // Ignore storage errors safely.
  }
}

export function getUnavailableCapabilities(): NotificationCapabilityState {
  return {
    supported: false,
    permission: "unsupported",
    exactAlarm: "unsupported",
    channelReady: false,
    schedulingMode: "unavailable",
  };
}

export async function ensureRestTimerChannel(): Promise<boolean> {
  if (!activeAdapter.isNative() || !activeAdapter.isAndroid()) {
    return activeAdapter.isNative();
  }
  if (channelInitialized) return true;
  try {
    await activeAdapter.createChannel();
    channelInitialized = true;
    return true;
  } catch {
    return false;
  }
}

export async function checkNotificationCapabilities(): Promise<NotificationCapabilityState> {
  if (!activeAdapter.isNative()) {
    return getUnavailableCapabilities();
  }

  try {
    const permRes = await activeAdapter.checkPermissions();
    const permission = permRes.display;
    let exactAlarm: PermissionState | "unsupported" = "unsupported";

    if (activeAdapter.isAndroid()) {
      try {
        const exactRes = await activeAdapter.checkExactNotificationSetting();
        exactAlarm = exactRes.exact_alarm;
      } catch {
        exactAlarm = "denied";
      }
    } else if (getAppPlatform() === "ios") {
      exactAlarm = "granted";
    }

    const channelReady =
      permission === "granted" ? await ensureRestTimerChannel() : channelInitialized;

    let schedulingMode: NotificationCapabilityState["schedulingMode"] = "unavailable";
    if (permission === "granted") {
      schedulingMode = exactAlarm === "granted" ? "exact" : "inexact";
    }

    return {
      supported: true,
      permission,
      exactAlarm,
      channelReady,
      schedulingMode,
    };
  } catch {
    return getUnavailableCapabilities();
  }
}

export async function requestRestTimerNotificationPermission(): Promise<NotificationCapabilityState> {
  if (!activeAdapter.isNative()) {
    return getUnavailableCapabilities();
  }

  try {
    await activeAdapter.requestPermissions();
  } catch {
    // Fall through to re-read actual permission state safely.
  }
  return checkNotificationCapabilities();
}

/**
 * Directs the user to Android "Alarms & reminders" settings ONLY when called
 * from an explicit user action explaining why exact timing helps reliability.
 */
export async function openExactAlarmSettings(): Promise<NotificationCapabilityState> {
  if (!activeAdapter.isNative() || !activeAdapter.isAndroid()) {
    return checkNotificationCapabilities();
  }
  try {
    await activeAdapter.changeExactNotificationSetting();
  } catch {
    // Return updated capability state cleanly without throwing.
  }
  return checkNotificationCapabilities();
}

export async function cancelRestTimerNotification(): Promise<void> {
  if (!activeAdapter.isNative()) return;
  try {
    await activeAdapter.cancel(REST_TIMER_NOTIFICATION_ID);
  } catch {
    // Never fail workout logging or timer controls if notification cancel fails.
  }
}

export async function scheduleRestTimerNotification(
  endAtMs: number,
  sessionId: string,
  options?: { requestPermissionIfNeeded?: boolean }
): Promise<ScheduleRestNotificationResult> {
  if (!activeAdapter.isNative()) {
    return {
      scheduled: false,
      mode: "none",
      capability: getUnavailableCapabilities(),
    };
  }

  if (!Number.isFinite(endAtMs) || endAtMs <= Date.now()) {
    await cancelRestTimerNotification();
    return {
      scheduled: false,
      mode: "none",
      capability: await checkNotificationCapabilities(),
    };
  }

  let capability = await checkNotificationCapabilities();
  if (
    capability.supported &&
    (capability.permission === "prompt" ||
      capability.permission === "prompt-with-rationale") &&
    options?.requestPermissionIfNeeded
  ) {
    capability = await requestRestTimerNotificationPermission();
  }

  if (capability.permission !== "granted") {
    return {
      scheduled: false,
      mode: "none",
      capability,
    };
  }

  await ensureRestTimerChannel();
  const useExact = capability.exactAlarm === "granted";

  try {
    // Replace any previously scheduled rest notification atomically using our reserved ID.
    await cancelRestTimerNotification();
    const res = await activeAdapter.schedule({
      id: REST_TIMER_NOTIFICATION_ID,
      title: REST_TIMER_NOTIFICATION_TITLE,
      body: REST_TIMER_NOTIFICATION_BODY,
      at: new Date(endAtMs),
      channelId: REST_TIMER_NOTIFICATION_CHANNEL_ID,
      smallIcon: REST_TIMER_SMALL_ICON,
      iconColor: REST_TIMER_ICON_COLOR,
      isExactNotification: useExact,
      extra: {
        type: "rest_timer",
        sessionId,
        endAt: endAtMs,
      },
    });

    const resolvedMode: RestTimerNotificationMode =
      useExact && !res.warning ? "exact" : "inexact";

    return {
      scheduled: true,
      mode: resolvedMode,
      capability: {
        ...capability,
        schedulingMode: resolvedMode,
      },
      warning: res.warning?.message,
    };
  } catch {
    return {
      scheduled: false,
      mode: "none",
      capability,
    };
  }
}

export async function reconcileRestTimerNotification(
  state: PersistedRestTimerState,
  nowMs: number = Date.now()
): Promise<ScheduleRestNotificationResult> {
  if (!activeAdapter.isNative()) {
    return {
      scheduled: false,
      mode: "none",
      capability: getUnavailableCapabilities(),
    };
  }

  const isRunningFuture =
    state.status === "running" && state.endAt !== null && state.endAt > nowMs;

  if (!isRunningFuture) {
    try {
      const pending = await activeAdapter.getPending();
      if (pending.some((n) => n.id === REST_TIMER_NOTIFICATION_ID)) {
        await cancelRestTimerNotification();
      }
    } catch {
      await cancelRestTimerNotification();
    }
    return {
      scheduled: false,
      mode: "none",
      capability: await checkNotificationCapabilities(),
    };
  }

  try {
    const pending = await activeAdapter.getPending();
    const existing = pending.find((n) => n.id === REST_TIMER_NOTIFICATION_ID);
    const sameTargetTime =
      existing &&
      existing.atMs !== null &&
      Math.abs(existing.atMs - state.endAt!) <= 2000;

    if (sameTargetTime) {
      const capability = await checkNotificationCapabilities();
      const mode: RestTimerNotificationMode =
        capability.schedulingMode === "exact"
          ? "exact"
          : capability.schedulingMode === "inexact"
            ? "inexact"
            : "none";
      return {
        scheduled: mode !== "none",
        mode,
        capability,
      };
    }
  } catch {
    // Fall through to safely reschedule without prompting.
  }

  return scheduleRestTimerNotification(state.endAt!, state.sessionId, {
    requestPermissionIfNeeded: false,
  });
}

export async function clearRestTimerForSession(sessionId: string): Promise<void> {
  clearRestTimerState(sessionId);
  await cancelRestTimerNotification();
}
