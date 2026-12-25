import { useEffect, useRef } from "react";
import {
  subscribeToAppLifecycle,
  type AppLifecycleCallbacks,
} from "../services/nativeApp.service";

/**
 * Subscribes to app background/foreground lifecycle events (`appStateChange`,
 * `pause`, `resume`) on native platforms and `visibilitychange` on web/PWA.
 * Safe under React StrictMode and always cleans up listeners on unmount.
 */
export function useNativeAppLifecycle(callbacks: AppLifecycleCallbacks): void {
  const callbacksRef = useRef(callbacks);

  useEffect(() => {
    callbacksRef.current = callbacks;
  });

  useEffect(() => {
    return subscribeToAppLifecycle({
      onStateChange: (isActive) => callbacksRef.current.onStateChange?.(isActive),
      onPause: () => callbacksRef.current.onPause?.(),
      onResume: () => callbacksRef.current.onResume?.(),
    });
  }, []);
}
