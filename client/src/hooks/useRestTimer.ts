import { useEffect, useRef, useState } from "react";
import {
  REST_TIMER_DEFAULT_SECONDS,
  cancelRestTimerNotification,
  checkNotificationCapabilities,
  clampRestTimerDuration,
  computeRemainingSeconds,
  createIdleRestTimerState,
  getUnavailableCapabilities,
  loadRestTimerState,
  openExactAlarmSettings as openNativeExactAlarmSettings,
  reconcileRestTimerNotification,
  reconcileRestTimerState,
  requestRestTimerNotificationPermission,
  saveRestTimerState,
  scheduleRestTimerNotification,
  type NotificationCapabilityState,
  type PersistedRestTimerState,
} from "../services/restTimer.service";
import { subscribeToAppLifecycle } from "../services/nativeApp.service";

export interface UseRestTimerOptions {
  sessionId: string;
  defaultSeconds?: number;
  autoStartTrigger?: number;
}

export interface UseRestTimerResult {
  timeLeft: number;
  status: PersistedRestTimerState["status"];
  isActive: boolean;
  defaultSeconds: number;
  capability: NotificationCapabilityState;
  notificationMode: PersistedRestTimerState["notificationMode"];
  notificationScheduled: boolean;
  start: (seconds?: number, requestPermission?: boolean) => void;
  pause: () => void;
  resume: () => void;
  toggle: () => void;
  reset: () => void;
  dismiss: () => void;
  selectDuration: (seconds: number) => void;
  enableNotifications: () => Promise<void>;
  openExactAlarmSettings: () => Promise<void>;
}

export function useRestTimer({
  sessionId,
  defaultSeconds = REST_TIMER_DEFAULT_SECONDS,
  autoStartTrigger = 0,
}: UseRestTimerOptions): UseRestTimerResult {
  const [timerState, setTimerState] = useState<PersistedRestTimerState>(() => {
    const loaded = loadRestTimerState(sessionId, defaultSeconds);
    if (loaded.expired) {
      saveRestTimerState(loaded.state);
    }
    return loaded.state;
  });
  const [trackedSessionKey, setTrackedSessionKey] = useState(
    `${sessionId}:${defaultSeconds}`
  );
  const [capability, setCapability] = useState<NotificationCapabilityState>(() =>
    getUnavailableCapabilities()
  );

  const sessionKey = `${sessionId}:${defaultSeconds}`;
  if (trackedSessionKey !== sessionKey) {
    setTrackedSessionKey(sessionKey);
    const loaded = loadRestTimerState(sessionId, defaultSeconds);
    if (loaded.expired) {
      saveRestTimerState(loaded.state);
    }
    setTimerState(loaded.state);
  }

  const timerStateRef = useRef<PersistedRestTimerState>(timerState);
  const sessionIdRef = useRef(sessionId);
  const lastAutoTriggerRef = useRef(autoStartTrigger);
  const mountedRef = useRef(true);

  useEffect(() => {
    timerStateRef.current = timerState;
  }, [timerState]);

  const commitState = (next: PersistedRestTimerState) => {
    timerStateRef.current = next;
    saveRestTimerState(next);
    if (mountedRef.current) {
      setTimerState(next);
    }
  };

  const syncNotificationForRunningState = (
    targetState: PersistedRestTimerState,
    requestPermissionIfNeeded: boolean
  ) => {
    if (targetState.status !== "running" || targetState.endAt === null) return;
    const targetEndAt = targetState.endAt;

    void scheduleRestTimerNotification(targetEndAt, targetState.sessionId, {
      requestPermissionIfNeeded,
    }).then((result) => {
      if (!mountedRef.current) return;
      setCapability(result.capability);

      const current = timerStateRef.current;
      // Only apply metadata if the timer is still running for this exact endAt.
      if (
        current.sessionId === targetState.sessionId &&
        current.status === "running" &&
        current.endAt === targetEndAt
      ) {
        commitState({
          ...current,
          notificationScheduled: result.scheduled,
          notificationMode: result.mode,
        });
      }
    });
  };

  const start = (seconds?: number, requestPermission: boolean = true) => {
    const now = Date.now();
    const duration =
      typeof seconds === "number" && Number.isFinite(seconds) && seconds > 0
        ? Math.round(seconds)
        : timerStateRef.current.defaultSeconds;
    const nextState: PersistedRestTimerState = {
      version: 1,
      sessionId,
      status: "running",
      defaultSeconds: timerStateRef.current.defaultSeconds,
      endAt: now + duration * 1000,
      remainingSeconds: duration,
      updatedAt: now,
      notificationScheduled: false,
      notificationMode: "none",
    };
    commitState(nextState);
    syncNotificationForRunningState(nextState, requestPermission);
  };

  const pause = () => {
    const current = timerStateRef.current;
    if (current.status !== "running") return;
    const now = Date.now();
    const remaining = computeRemainingSeconds(current.endAt, now);
    const nextState: PersistedRestTimerState = {
      ...current,
      status: remaining > 0 ? "paused" : "completed",
      endAt: null,
      remainingSeconds: remaining,
      updatedAt: now,
      notificationScheduled: false,
      notificationMode: "none",
    };
    commitState(nextState);
    void cancelRestTimerNotification();
  };

  const resume = () => {
    const current = timerStateRef.current;
    const secondsToRun =
      current.status === "paused" && current.remainingSeconds > 0
        ? current.remainingSeconds
        : current.status === "idle" || current.status === "completed"
          ? current.defaultSeconds
          : 0;
    if (secondsToRun <= 0) return;
    start(secondsToRun, true);
  };

  const toggle = () => {
    if (timerStateRef.current.status === "running") {
      pause();
    } else {
      resume();
    }
  };

  const reset = () => {
    const now = Date.now();
    const nextState = createIdleRestTimerState(
      sessionId,
      timerStateRef.current.defaultSeconds,
      now
    );
    commitState(nextState);
    void cancelRestTimerNotification();
  };

  const dismiss = () => {
    reset();
  };

  const selectDuration = (seconds: number) => {
    const safeSeconds = clampRestTimerDuration(seconds);
    const now = Date.now();
    const current = timerStateRef.current;

    if (current.status === "running") {
      const nextState: PersistedRestTimerState = {
        ...current,
        sessionId,
        status: "running",
        defaultSeconds: safeSeconds,
        endAt: now + safeSeconds * 1000,
        remainingSeconds: safeSeconds,
        updatedAt: now,
        notificationScheduled: false,
        notificationMode: "none",
      };
      commitState(nextState);
      syncNotificationForRunningState(nextState, true);
      return;
    }

    const nextState = createIdleRestTimerState(sessionId, safeSeconds, now);
    commitState(nextState);
    void cancelRestTimerNotification();
  };

  const enableNotifications = async () => {
    const updatedCap = await requestRestTimerNotificationPermission();
    if (!mountedRef.current) return;
    setCapability(updatedCap);
    if (
      updatedCap.permission === "granted" &&
      timerStateRef.current.status === "running" &&
      timerStateRef.current.endAt !== null
    ) {
      syncNotificationForRunningState(timerStateRef.current, false);
    }
  };

  const openExactAlarmSettings = async () => {
    const updatedCap = await openNativeExactAlarmSettings();
    if (!mountedRef.current) return;
    setCapability(updatedCap);
    if (
      updatedCap.permission === "granted" &&
      timerStateRef.current.status === "running" &&
      timerStateRef.current.endAt !== null
    ) {
      syncNotificationForRunningState(timerStateRef.current, false);
    }
  };

  // Reconcile native notification state when sessionId changes or component mounts
  useEffect(() => {
    mountedRef.current = true;
    const loaded = loadRestTimerState(sessionId, defaultSeconds);
    if (sessionIdRef.current !== sessionId) {
      sessionIdRef.current = sessionId;
      lastAutoTriggerRef.current = autoStartTrigger;
    }

    timerStateRef.current = loaded.state;
    if (loaded.expired) {
      saveRestTimerState(loaded.state);
      void cancelRestTimerNotification();
    }

    void checkNotificationCapabilities().then((cap) => {
      if (mountedRef.current) setCapability(cap);
    });
    void reconcileRestTimerNotification(loaded.state).then((res) => {
      if (!mountedRef.current) return;
      setCapability(res.capability);
      if (loaded.state.status === "running" && timerStateRef.current.endAt === loaded.state.endAt) {
        commitState({
          ...timerStateRef.current,
          notificationScheduled: res.scheduled,
          notificationMode: res.mode,
        });
      }
    });

    return () => {
      mountedRef.current = false;
    };
    // Intentionally scoped to sessionId/defaultSeconds so mount reconciles once without restarting expired timers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, defaultSeconds]);

  // Respond strictly to increments of autoStartTrigger (e.g. completing a set), never on remount.
  useEffect(() => {
    if (autoStartTrigger > lastAutoTriggerRef.current) {
      lastAutoTriggerRef.current = autoStartTrigger;
      start(timerStateRef.current.defaultSeconds, true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStartTrigger]);

  // Active foreground countdown tick + absolute-timestamp reconciliation on resume
  useEffect(() => {
    if (timerState.status !== "running" || timerState.endAt === null) {
      return;
    }

    const tick = () => {
      const current = timerStateRef.current;
      if (current.status !== "running" || current.endAt === null) return;
      const reconciled = reconcileRestTimerState(current, Date.now());
      if (reconciled.expired) {
        commitState(reconciled.state);
        void cancelRestTimerNotification();
      } else if (reconciled.state.remainingSeconds !== current.remainingSeconds) {
        timerStateRef.current = reconciled.state;
        setTimerState(reconciled.state);
      }
    };

    tick();
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, [timerState.status, timerState.endAt]);

  // App lifecycle recovery (native appStateChange / resume + web visibilitychange)
  useEffect(() => {
    const handleForegroundRecovery = () => {
      const now = Date.now();
      const current = timerStateRef.current;
      const reconciled = reconcileRestTimerState(current, now);
      if (
        reconciled.expired ||
        reconciled.state.remainingSeconds !== current.remainingSeconds
      ) {
        commitState(reconciled.state);
      }

      if (reconciled.expired) {
        void cancelRestTimerNotification();
      }

      void reconcileRestTimerNotification(reconciled.state, now).then((res) => {
        if (!mountedRef.current) return;
        setCapability(res.capability);
        if (
          reconciled.state.status === "running" &&
          timerStateRef.current.status === "running" &&
          timerStateRef.current.endAt === reconciled.state.endAt &&
          (timerStateRef.current.notificationScheduled !== res.scheduled ||
            timerStateRef.current.notificationMode !== res.mode)
        ) {
          commitState({
            ...timerStateRef.current,
            notificationScheduled: res.scheduled,
            notificationMode: res.mode,
          });
        }
      });
    };

    return subscribeToAppLifecycle({
      onStateChange: (isActive) => {
        if (isActive) {
          handleForegroundRecovery();
        }
      },
      onResume: handleForegroundRecovery,
    });
  }, [sessionId]);

  return {
    timeLeft: timerState.remainingSeconds,
    status: timerState.status,
    isActive: timerState.status === "running",
    defaultSeconds: timerState.defaultSeconds,
    capability,
    notificationMode: timerState.notificationMode,
    notificationScheduled: timerState.notificationScheduled,
    start,
    pause,
    resume,
    toggle,
    reset,
    dismiss,
    selectDuration,
    enableNotifications,
    openExactAlarmSettings,
  };
}
