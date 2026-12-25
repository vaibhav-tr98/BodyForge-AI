import {
  createBackButtonCoordinator,
  resolveRouteBackDecision,
  setNativeAppAdapterForTesting,
  subscribeToAppLifecycle,
  type AppStatePayload,
  type BackButtonEvent,
  type NativeAppPluginAdapter,
} from "../nativeApp.service";

function createMockNativeAdapter(isNative = true) {
  let backListener: ((event: BackButtonEvent) => void) | null = null;
  let stateListener: ((state: AppStatePayload) => void) | null = null;
  let pauseListener: (() => void) | null = null;
  let resumeListener: (() => void) | null = null;

  const removeBack = jest.fn();
  const removeState = jest.fn();
  const removePause = jest.fn();
  const removeResume = jest.fn();
  const minimizeApp = jest.fn(async () => undefined);

  const adapter: NativeAppPluginAdapter = {
    isNative: () => isNative,
    minimizeApp,
    addBackButtonListener: jest.fn(async (listener) => {
      backListener = listener;
      return { remove: removeBack };
    }),
    addAppStateChangeListener: jest.fn(async (listener) => {
      stateListener = listener;
      return { remove: removeState };
    }),
    addPauseListener: jest.fn(async (listener) => {
      pauseListener = listener;
      return { remove: removePause };
    }),
    addResumeListener: jest.fn(async (listener) => {
      resumeListener = listener;
      return { remove: removeResume };
    }),
  };

  return {
    adapter,
    minimizeApp,
    removeBack,
    removeState,
    removePause,
    removeResume,
    emitBack: (event: BackButtonEvent) => backListener?.(event),
    emitState: (state: AppStatePayload) => stateListener?.(state),
    emitPause: () => pauseListener?.(),
    emitResume: () => resumeListener?.(),
  };
}

describe("nativeApp.service — Back-Button Coordinator & App Lifecycle", () => {
  afterEach(() => {
    setNativeAppAdapterForTesting(null);
  });

  describe("resolveRouteBackDecision", () => {
    it("navigates back on nested routes with React Router history", () => {
      expect(
        resolveRouteBackDecision({
          pathname: "/workouts/new",
          canGoBack: true,
          historyIdx: 2,
        })
      ).toEqual({ action: "navigate_back" });
    });

    it("falls back to parent route when deep-linked directly with no router history", () => {
      expect(
        resolveRouteBackDecision({
          pathname: "/workouts/new",
          canGoBack: false,
          historyIdx: 0,
        })
      ).toEqual({ action: "navigate_fallback", path: "/workouts" });

      expect(
        resolveRouteBackDecision({
          pathname: "/programs/builder",
          canGoBack: false,
          historyIdx: 0,
        })
      ).toEqual({ action: "navigate_fallback", path: "/programs" });
    });

    it("minimizes app on root routes (/dashboard, /, /login, /register) without relying only on window.history.length", () => {
      expect(
        resolveRouteBackDecision({
          pathname: "/dashboard",
          canGoBack: true,
          historyIdx: 0,
        })
      ).toEqual({ action: "minimize_app" });

      expect(
        resolveRouteBackDecision({
          pathname: "/dashboard",
          canGoBack: true,
          historyIdx: 3,
        })
      ).toEqual({ action: "minimize_app" });

      expect(
        resolveRouteBackDecision({
          pathname: "/",
          canGoBack: false,
          historyIdx: 0,
        })
      ).toEqual({ action: "minimize_app" });

      expect(
        resolveRouteBackDecision({
          pathname: "/login",
          canGoBack: false,
          historyIdx: 0,
        })
      ).toEqual({ action: "minimize_app" });
    });

    it("navigates back from /login when navigated there from /", () => {
      expect(
        resolveRouteBackDecision({
          pathname: "/login",
          canGoBack: true,
          historyIdx: 1,
        })
      ).toEqual({ action: "navigate_back" });
    });
  });

  describe("coordinator precedence", () => {
    it("enforces priority: keyboard > topmost overlay > protected route > nested nav > minimize", async () => {
      const mock = createMockNativeAdapter(true);
      setNativeAppAdapterForTesting(mock.adapter);

      const coordinator = createBackButtonCoordinator();
      let pathname = "/workouts/session/s1";
      let historyIdx = 1;
      let keyboardOpen = true;
      const navigateBack = jest.fn();
      const navigateTo = jest.fn();
      const dismissOverlay1 = jest.fn();
      const dismissOverlay2 = jest.fn();
      const onProtectedBack = jest.fn(() => true);

      coordinator.setRouterBridge({
        getPathname: () => pathname,
        getHistoryIdx: () => historyIdx,
        navigateBack,
        navigateTo,
        dismissKeyboard: () => {
          if (keyboardOpen) {
            keyboardOpen = false;
            return true;
          }
          return false;
        },
      });

      const unreg1 = coordinator.registerOverlay({ id: "ov-1", onDismiss: dismissOverlay1 });
      const unreg2 = coordinator.registerOverlay({ id: "ov-2", onDismiss: dismissOverlay2 });
      const unregRoute = coordinator.registerProtectedRoute({
        id: "workout-s1",
        onBack: onProtectedBack,
      });

      // 1. Keyboard dismissed first
      expect(await coordinator.handleBackButton({ canGoBack: true })).toEqual({
        action: "dismiss_keyboard",
      });
      expect(dismissOverlay2).not.toHaveBeenCalled();

      // 2. Topmost overlay dismissed next (LIFO)
      expect(await coordinator.handleBackButton({ canGoBack: true })).toEqual({
        action: "dismiss_overlay",
        overlayId: "ov-2",
      });
      expect(dismissOverlay2).toHaveBeenCalledTimes(1);
      expect(dismissOverlay1).not.toHaveBeenCalled();
      unreg2();

      // 3. Remaining overlay dismissed next
      expect(await coordinator.handleBackButton({ canGoBack: true })).toEqual({
        action: "dismiss_overlay",
        overlayId: "ov-1",
      });
      expect(dismissOverlay1).toHaveBeenCalledTimes(1);
      unreg1();

      // 4. Protected route intercepts (active workout confirmation)
      expect(await coordinator.handleBackButton({ canGoBack: true })).toEqual({
        action: "protected_route",
        routeHandlerId: "workout-s1",
      });
      expect(onProtectedBack).toHaveBeenCalledTimes(1);
      expect(navigateBack).not.toHaveBeenCalled();
      unregRoute();

      // 5. Normal nested route navigates back
      pathname = "/workouts/new";
      expect(await coordinator.handleBackButton({ canGoBack: true })).toEqual({
        action: "navigate_back",
      });
      expect(navigateBack).toHaveBeenCalledTimes(1);

      // 6. Root route minimizes app (never exits)
      pathname = "/dashboard";
      historyIdx = 0;
      expect(await coordinator.handleBackButton({ canGoBack: false })).toEqual({
        action: "minimize_app",
      });
      expect(mock.minimizeApp).toHaveBeenCalledTimes(1);
    });

    it("absorbs back press when topmost overlay has canDismiss() === false (pending mutation)", async () => {
      const mock = createMockNativeAdapter(true);
      setNativeAppAdapterForTesting(mock.adapter);

      const coordinator = createBackButtonCoordinator();
      const onDismiss = jest.fn();
      const onProtected = jest.fn(() => true);

      coordinator.registerProtectedRoute({ id: "route", onBack: onProtected });
      coordinator.registerOverlay({
        id: "locked-modal",
        onDismiss,
        canDismiss: () => false,
      });

      expect(await coordinator.handleBackButton({ canGoBack: true })).toEqual({
        action: "absorb_overlay",
        overlayId: "locked-modal",
      });
      expect(onDismiss).not.toHaveBeenCalled();
      expect(onProtected).not.toHaveBeenCalled();
    });

    it("prevents duplicate listener registration and removes handles safely even when cleanup runs before promise resolves", async () => {
      let resolveHandle!: (handle: { remove: () => void }) => void;
      const lateRemove = jest.fn();

      const adapter: NativeAppPluginAdapter = {
        isNative: () => true,
        minimizeApp: jest.fn(async () => undefined),
        addBackButtonListener: jest.fn(
          () =>
            new Promise((resolve) => {
              resolveHandle = resolve;
            })
        ),
        addAppStateChangeListener: jest.fn(async () => ({ remove: jest.fn() })),
        addPauseListener: jest.fn(async () => ({ remove: jest.fn() })),
        addResumeListener: jest.fn(async () => ({ remove: jest.fn() })),
      };
      setNativeAppAdapterForTesting(adapter);

      const coordinator = createBackButtonCoordinator();
      const cleanup1 = coordinator.mountNativeListener();
      const cleanup2 = coordinator.mountNativeListener();
      expect(cleanup2).toBe(cleanup1);
      expect(adapter.addBackButtonListener).toHaveBeenCalledTimes(1);

      // Unmount before async addListener resolves (simulates StrictMode unmount)
      cleanup1();
      resolveHandle({ remove: lateRemove });
      await Promise.resolve();
      await Promise.resolve();

      expect(lateRemove).toHaveBeenCalledTimes(1);
    });

    it("does not register native listeners on web/browser platforms", () => {
      const mock = createMockNativeAdapter(false);
      setNativeAppAdapterForTesting(mock.adapter);

      const coordinator = createBackButtonCoordinator();
      const cleanup = coordinator.mountNativeListener();
      expect(mock.adapter.addBackButtonListener).not.toHaveBeenCalled();
      cleanup();
    });
  });

  describe("subscribeToAppLifecycle", () => {
    it("forwards native appStateChange, pause, and resume events and removes all handles on cleanup", async () => {
      const mock = createMockNativeAdapter(true);
      setNativeAppAdapterForTesting(mock.adapter);

      const onStateChange = jest.fn();
      const onPause = jest.fn();
      const onResume = jest.fn();

      const unsub = subscribeToAppLifecycle({ onStateChange, onPause, onResume });
      await Promise.resolve();
      await Promise.resolve();

      mock.emitPause();
      mock.emitState({ isActive: false });
      mock.emitState({ isActive: true });
      mock.emitResume();

      expect(onPause).toHaveBeenCalledTimes(1);
      expect(onResume).toHaveBeenCalledTimes(1);
      expect(onStateChange).toHaveBeenNthCalledWith(1, false);
      expect(onStateChange).toHaveBeenNthCalledWith(2, true);

      unsub();
      expect(mock.removeState).toHaveBeenCalledTimes(1);
      expect(mock.removePause).toHaveBeenCalledTimes(1);
      expect(mock.removeResume).toHaveBeenCalledTimes(1);
    });
  });
});
