import { useEffect } from "react";
import { router } from "../../routes/AppRouter";
import { backButtonCoordinator, getHistoryIndex } from "../../services/nativeApp.service";
import { dismissSoftKeyboardIfOpen } from "../../hooks/useVisualViewportKeyboard";

/**
 * Mounts the single centralized Android hardware back-button listener for the
 * lifetime of the application without re-registering across route layouts.
 */
export default function NativeAppBridge() {
  useEffect(() => {
    backButtonCoordinator.setRouterBridge({
      getPathname: () => router.state.location.pathname,
      getHistoryIdx: () => getHistoryIndex(),
      navigateBack: () => {
        void router.navigate(-1);
      },
      navigateTo: (path: string) => {
        void router.navigate(path);
      },
      dismissKeyboard: dismissSoftKeyboardIfOpen,
    });

    const cleanupListener = backButtonCoordinator.mountNativeListener();

    return () => {
      cleanupListener();
      backButtonCoordinator.setRouterBridge(null);
    };
  }, []);

  return null;
}
