import React from "react";
import { useRestTimer, type UseRestTimerResult } from "../useRestTimer";
import {
  REST_TIMER_NOTIFICATION_ID,
  loadRestTimerState,
  saveRestTimerState,
  setLocalNotificationsAdapterForTesting,
  type LocalNotificationsAdapter,
} from "../../services/restTimer.service";
import {
  setNativeAppAdapterForTesting,
  type NativeAppPluginAdapter,
} from "../../services/nativeApp.service";

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (k: string) => store.get(k) ?? null,
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    removeItem: (k: string) => {
      store.delete(k);
    },
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
  };
}

function mountHook<T>(fn: () => T) {
  const states: unknown[] = [];
  const refs: Array<{ current: unknown }> = [];
  const effectRecords: Array<{ deps?: unknown[]; cleanup?: () => void }> = [];

  const origUseState = React.useState;
  const origUseRef = React.useRef;
  const origUseEffect = React.useEffect;

  function render(): T {
    let stateIdx = 0;
    let refIdx = 0;
    let effectIdx = 0;
    const toRun: Array<{ idx: number; effect: () => void | (() => void); deps?: unknown[] }> = [];

    React.useState = (<S,>(init: S | (() => S)) => {
      const idx = stateIdx++;
      if (!(idx in states)) {
        states[idx] = typeof init === "function" ? (init as () => S)() : init;
      }
      const setState: React.Dispatch<React.SetStateAction<S>> = (next) => {
        const cur = states[idx] as S;
        states[idx] = typeof next === "function" ? (next as (p: S) => S)(cur) : next;
      };
      return [states[idx] as S, setState];
    }) as typeof React.useState;

    React.useRef = (<R,>(init: R) => {
      const idx = refIdx++;
      if (!(idx in refs)) {
        refs[idx] = { current: init };
      }
      return refs[idx] as React.MutableRefObject<R>;
    }) as typeof React.useRef;

    React.useEffect = ((effect: () => void | (() => void), deps?: unknown[]) => {
      const idx = effectIdx++;
      const prev = effectRecords[idx];
      const changed =
        !prev ||
        !deps ||
        !prev.deps ||
        deps.length !== prev.deps.length ||
        deps.some((d, i) => !Object.is(d, prev.deps![i]));
      if (changed) {
        toRun.push({ idx, effect, deps });
      }
    }) as typeof React.useEffect;

    let result: T;
    try {
      result = fn();
    } finally {
      React.useState = origUseState;
      React.useRef = origUseRef;
      React.useEffect = origUseEffect;
    }

    for (const item of toRun) {
      effectRecords[item.idx]?.cleanup?.();
      const cleanup = item.effect();
      effectRecords[item.idx] = {
        deps: item.deps,
        cleanup: typeof cleanup === "function" ? cleanup : undefined,
      };
    }

    return result;
  }

  function unmount() {
    for (const rec of effectRecords) {
      rec?.cleanup?.();
    }
  }

  return { render, unmount };
}

async function flushPromises() {
  for (let i = 0; i < 20; i++) {
    await Promise.resolve();
  }
}

describe("useRestTimer", () => {
  const originalWindow = (globalThis as { window?: unknown }).window;
  let resumeCallback: (() => void) | null = null;
  let scheduleMock: jest.Mock;
  let cancelMock: jest.Mock;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(1_700_000_000_000);
    (globalThis as { window?: unknown }).window = { localStorage: createMemoryStorage() };
    resumeCallback = null;

    const nativeAdapter: NativeAppPluginAdapter = {
      isNative: () => true,
      minimizeApp: jest.fn(async () => undefined),
      addBackButtonListener: jest.fn(async () => ({ remove: jest.fn() })),
      addAppStateChangeListener: jest.fn(async () => ({ remove: jest.fn() })),
      addPauseListener: jest.fn(async () => ({ remove: jest.fn() })),
      addResumeListener: jest.fn(async (cb) => {
        resumeCallback = cb;
        return { remove: jest.fn() };
      }),
    };
    setNativeAppAdapterForTesting(nativeAdapter);

    scheduleMock = jest.fn(async () => ({}));
    cancelMock = jest.fn(async () => undefined);
    const notifAdapter: LocalNotificationsAdapter = {
      isNative: () => true,
      isAndroid: () => true,
      checkPermissions: jest.fn(async () => ({ display: "granted" as const })),
      requestPermissions: jest.fn(async () => ({ display: "granted" as const })),
      checkExactNotificationSetting: jest.fn(async () => ({ exact_alarm: "granted" as const })),
      changeExactNotificationSetting: jest.fn(async () => ({ exact_alarm: "granted" as const })),
      createChannel: jest.fn(async () => undefined),
      schedule: scheduleMock,
      cancel: cancelMock,
      getPending: jest.fn(async () => []),
    };
    setLocalNotificationsAdapterForTesting(notifAdapter);
  });

  afterEach(() => {
    jest.useRealTimers();
    setLocalNotificationsAdapterForTesting(null);
    setNativeAppAdapterForTesting(null);
    if (originalWindow !== undefined) {
      (globalThis as { window?: unknown }).window = originalWindow;
    } else {
      delete (globalThis as { window?: unknown }).window;
    }
  });

  it("supports start, pause, resume, reset, and dismiss with notification scheduling & cancellation", async () => {
    const hook = mountHook<UseRestTimerResult>(() =>
      useRestTimer({ sessionId: "s-1", defaultSeconds: 90, autoStartTrigger: 0 })
    );

    let timer = hook.render();
    expect(timer.status).toBe("idle");
    expect(timer.timeLeft).toBe(90);

    // Start
    timer.start();
    await flushPromises();
    timer = hook.render();
    expect(timer.status).toBe("running");
    expect(scheduleMock).toHaveBeenCalledTimes(1);

    // Advance 30s and pause
    jest.advanceTimersByTime(30_000);
    timer.pause();
    await flushPromises();
    timer = hook.render();
    expect(timer.status).toBe("paused");
    expect(timer.timeLeft).toBe(60);
    expect(cancelMock).toHaveBeenCalledWith(REST_TIMER_NOTIFICATION_ID);

    // Resume preserves remaining 60s and reschedules
    timer.resume();
    await flushPromises();
    timer = hook.render();
    expect(timer.status).toBe("running");
    expect(timer.timeLeft).toBe(60);
    expect(scheduleMock).toHaveBeenCalledTimes(2);

    // Reset returns to idle 90s and cancels notification
    timer.reset();
    await flushPromises();
    timer = hook.render();
    expect(timer.status).toBe("idle");
    expect(timer.timeLeft).toBe(90);

    // Dismiss also cancels and resets cleanly
    timer.start(45);
    await flushPromises();
    timer.dismiss();
    await flushPromises();
    timer = hook.render();
    expect(timer.status).toBe("idle");
    expect(timer.timeLeft).toBe(90);

    hook.unmount();
  });

  it("restores an active timer across remount and expires cleanly after simulated backgrounding", async () => {
    const now = Date.now();
    saveRestTimerState({
      version: 1,
      sessionId: "s-recover",
      status: "running",
      defaultSeconds: 90,
      endAt: now + 50_000,
      remainingSeconds: 50,
      updatedAt: now,
      notificationScheduled: true,
      notificationMode: "exact",
    });

    // Simulate remount 20s later
    jest.setSystemTime(now + 20_000);
    const hook = mountHook<UseRestTimerResult>(() =>
      useRestTimer({ sessionId: "s-recover", defaultSeconds: 90, autoStartTrigger: 0 })
    );
    await flushPromises();
    hook.render();
    await flushPromises();
    let timer = hook.render();

    expect(timer.status).toBe("running");
    expect(timer.timeLeft).toBe(30);

    // Simulate app backgrounded for 40s then resumed -> timer expires to 00:00 completed without restarting
    jest.setSystemTime(now + 60_000);
    resumeCallback?.();
    await flushPromises();
    timer = hook.render();

    expect(timer.status).toBe("completed");
    expect(timer.timeLeft).toBe(0);
    expect(loadRestTimerState("s-recover", 90).state.status).toBe("completed");

    hook.unmount();
  });

  it("does not falsely restart an expired timer on remount when autoStartTrigger is already non-zero", async () => {
    const now = Date.now();
    saveRestTimerState({
      version: 1,
      sessionId: "s-expired",
      status: "running",
      defaultSeconds: 90,
      endAt: now - 10_000,
      remainingSeconds: 10,
      updatedAt: now - 100_000,
      notificationScheduled: true,
      notificationMode: "exact",
    });

    const hook = mountHook<UseRestTimerResult>(() =>
      useRestTimer({ sessionId: "s-expired", defaultSeconds: 90, autoStartTrigger: 3 })
    );
    const timer = hook.render();
    await flushPromises();

    expect(timer.status).toBe("completed");
    expect(timer.timeLeft).toBe(0);
    expect(scheduleMock).not.toHaveBeenCalled();

    hook.unmount();
  });
});
