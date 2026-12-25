import React from "react";
import { useKeepAwake, setKeepAwakeAdapterForTesting, type KeepAwakeAdapter } from "../useKeepAwake";
import {
  setNativeAppAdapterForTesting,
  type AppStatePayload,
  type NativeAppPluginAdapter,
} from "../../services/nativeApp.service";

function mountKeepAwake(initialActive: boolean) {
  let active = initialActive;
  const refs: Array<{ current: unknown }> = [];
  const cleanups: Array<() => void> = [];
  let prevActive: boolean | undefined;

  const origUseRef = React.useRef;
  const origUseEffect = React.useEffect;

  function render(nextActive: boolean = active) {
    active = nextActive;
    let refIdx = 0;
    const toRun: Array<() => void | (() => void)> = [];

    React.useRef = (<T,>(init: T) => {
      const idx = refIdx++;
      if (!(idx in refs)) refs[idx] = { current: init };
      return refs[idx] as React.MutableRefObject<T>;
    }) as typeof React.useRef;

    React.useEffect = ((effect: () => void | (() => void), deps?: unknown[]) => {
      const depVal = deps?.[0] as boolean | undefined;
      if (prevActive === undefined || prevActive !== depVal) {
        prevActive = depVal;
        toRun.push(effect);
      }
    }) as typeof React.useEffect;

    try {
      // eslint-disable-next-line react-hooks/rules-of-hooks
      useKeepAwake(active);
    } finally {
      React.useRef = origUseRef;
      React.useEffect = origUseEffect;
    }

    for (const eff of toRun) {
      while (cleanups.length > 0) {
        cleanups.pop()?.();
      }
      const c = eff();
      if (typeof c === "function") cleanups.push(c);
    }
  }

  function unmount() {
    while (cleanups.length > 0) {
      cleanups.pop()?.();
    }
  }

  return { render, unmount };
}

async function flush() {
  for (let i = 0; i < 15; i++) {
    await Promise.resolve();
  }
}

describe("useKeepAwake", () => {
  let stateCb: ((s: AppStatePayload) => void) | null = null;
  let pauseCb: (() => void) | null = null;
  let resumeCb: (() => void) | null = null;
  let keepAwakeMock: jest.Mock;
  let allowSleepMock: jest.Mock;
  let isSupportedMock: jest.Mock;

  beforeEach(() => {
    stateCb = null;
    pauseCb = null;
    resumeCb = null;
    keepAwakeMock = jest.fn(async () => undefined);
    allowSleepMock = jest.fn(async () => undefined);
    isSupportedMock = jest.fn(async () => true);

    const nativeAdapter: NativeAppPluginAdapter = {
      isNative: () => true,
      minimizeApp: jest.fn(async () => undefined),
      addBackButtonListener: jest.fn(async () => ({ remove: jest.fn() })),
      addAppStateChangeListener: jest.fn(async (cb) => {
        stateCb = cb;
        return { remove: jest.fn() };
      }),
      addPauseListener: jest.fn(async (cb) => {
        pauseCb = cb;
        return { remove: jest.fn() };
      }),
      addResumeListener: jest.fn(async (cb) => {
        resumeCb = cb;
        return { remove: jest.fn() };
      }),
    };
    setNativeAppAdapterForTesting(nativeAdapter);

    const awakeAdapter: KeepAwakeAdapter = {
      isNative: () => true,
      isSupported: isSupportedMock,
      keepAwake: keepAwakeMock,
      allowSleep: allowSleepMock,
    };
    setKeepAwakeAdapterForTesting(awakeAdapter);
  });

  afterEach(() => {
    setKeepAwakeAdapterForTesting(null);
    setNativeAppAdapterForTesting(null);
  });

  it("acquires only during active workout, releases on backgrounding, re-acquires on resume, and releases on completion/unmount", async () => {
    const hook = mountKeepAwake(false);
    hook.render(false);
    await flush();
    expect(keepAwakeMock).not.toHaveBeenCalled();

    // Activate workout -> acquire once
    hook.render(true);
    await flush();
    expect(keepAwakeMock).toHaveBeenCalledTimes(1);

    // Background -> release
    pauseCb?.();
    stateCb?.({ isActive: false });
    await flush();
    expect(allowSleepMock).toHaveBeenCalledTimes(1);

    // Resume while workout active -> re-acquire once (idempotent)
    stateCb?.({ isActive: true });
    resumeCb?.();
    await flush();
    expect(keepAwakeMock).toHaveBeenCalledTimes(2);

    // Complete workout (active -> false) -> release
    hook.render(false);
    await flush();
    expect(allowSleepMock).toHaveBeenCalledTimes(2);

    // Resume after workout completed -> must NOT re-acquire
    resumeCb?.();
    await flush();
    expect(keepAwakeMock).toHaveBeenCalledTimes(2);

    hook.unmount();
  });

  it("releases screen wake cleanly on unmount including StrictMode race while keepAwake() is in flight", async () => {
    let resolveKeepAwake!: () => void;
    keepAwakeMock.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveKeepAwake = resolve;
        })
    );

    const hook = mountKeepAwake(true);
    hook.render(true);
    await flush();

    // Unmount before keepAwake() promise finishes
    hook.unmount();
    resolveKeepAwake();
    await flush();

    expect(allowSleepMock).toHaveBeenCalledTimes(1);
  });

  it("does nothing safely when plugin is unsupported or running on web", async () => {
    isSupportedMock.mockResolvedValueOnce(false);
    const hook1 = mountKeepAwake(true);
    hook1.render(true);
    await flush();
    expect(keepAwakeMock).not.toHaveBeenCalled();
    hook1.unmount();

    setKeepAwakeAdapterForTesting({
      isNative: () => false,
      isSupported: isSupportedMock,
      keepAwake: keepAwakeMock,
      allowSleep: allowSleepMock,
    });
    const hook2 = mountKeepAwake(true);
    hook2.render(true);
    await flush();
    expect(keepAwakeMock).not.toHaveBeenCalled();
    hook2.unmount();
  });
});
