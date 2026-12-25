import { useEffect, useRef } from "react";
import { isNativePlatform } from "../utils/platform";
import { subscribeToAppLifecycle } from "../services/nativeApp.service";

export interface KeepAwakeAdapter {
  isNative: () => boolean;
  isSupported: () => Promise<boolean>;
  keepAwake: () => Promise<void>;
  allowSleep: () => Promise<void>;
}

const defaultKeepAwakeAdapter: KeepAwakeAdapter = {
  isNative: () => isNativePlatform(),
  async isSupported() {
    const { KeepAwake } = await import("@capacitor-community/keep-awake");
    const result = await KeepAwake.isSupported();
    return Boolean(result.isSupported);
  },
  async keepAwake() {
    const { KeepAwake } = await import("@capacitor-community/keep-awake");
    await KeepAwake.keepAwake();
  },
  async allowSleep() {
    const { KeepAwake } = await import("@capacitor-community/keep-awake");
    await KeepAwake.allowSleep();
  },
};

let activeAdapter: KeepAwakeAdapter = defaultKeepAwakeAdapter;

export function setKeepAwakeAdapterForTesting(
  adapter: KeepAwakeAdapter | null
): void {
  activeAdapter = adapter ?? defaultKeepAwakeAdapter;
}

/**
 * Keeps the screen awake strictly while `active` is true AND the native app
 * is foregrounded. Releases cleanly on backgrounding, workout completion,
 * route exit, and React StrictMode unmount/remount cycles.
 */
export function useKeepAwake(active: boolean): void {
  const activeRef = useRef(active);

  useEffect(() => {
    activeRef.current = active;
    if (!activeAdapter.isNative()) {
      return;
    }

    let disposed = false;
    let isForeground = true;
    let isHeld = false;
    let supportedCache: boolean | null = null;
    let serialChain: Promise<void> = Promise.resolve();

    const enqueue = (task: () => Promise<void>) => {
      serialChain = serialChain.then(task, task).catch(() => undefined);
    };

    const ensureSupported = async (): Promise<boolean> => {
      if (supportedCache !== null) return supportedCache;
      try {
        supportedCache = await activeAdapter.isSupported();
      } catch {
        supportedCache = false;
      }
      return supportedCache;
    };

    const acquire = () => {
      enqueue(async () => {
        if (disposed || !activeRef.current || !isForeground || isHeld) {
          return;
        }
        const supported = await ensureSupported();
        if (!supported || disposed || !activeRef.current || !isForeground || isHeld) {
          return;
        }
        try {
          await activeAdapter.keepAwake();
          isHeld = true;
          // If disposed or backgrounded while keepAwake() was in flight, release immediately.
          if (disposed || !activeRef.current || !isForeground) {
            await activeAdapter.allowSleep();
            isHeld = false;
          }
        } catch {
          isHeld = false;
        }
      });
    };

    const release = () => {
      enqueue(async () => {
        if (!isHeld) return;
        try {
          await activeAdapter.allowSleep();
        } catch {
          // Ignore plugin release failure safely.
        } finally {
          isHeld = false;
        }
      });
    };

    if (active) {
      acquire();
    } else {
      release();
    }

    const unsubscribeLifecycle = subscribeToAppLifecycle({
      onStateChange: (isActive) => {
        isForeground = isActive;
        if (isActive && activeRef.current) {
          acquire();
        } else {
          release();
        }
      },
      onPause: () => {
        isForeground = false;
        release();
      },
      onResume: () => {
        isForeground = true;
        if (activeRef.current) {
          acquire();
        }
      },
    });

    return () => {
      disposed = true;
      unsubscribeLifecycle();
      release();
    };
  }, [active]);
}
