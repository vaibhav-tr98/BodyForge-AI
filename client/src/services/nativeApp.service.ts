import { isNativePlatform } from "../utils/platform";

export interface BackButtonEvent {
  canGoBack: boolean;
}

export interface AppStatePayload {
  isActive: boolean;
}

export interface NativeListenerHandle {
  remove: () => Promise<void> | void;
}

export interface NativeAppPluginAdapter {
  isNative: () => boolean;
  minimizeApp: () => Promise<void>;
  addBackButtonListener: (
    listener: (event: BackButtonEvent) => void
  ) => Promise<NativeListenerHandle>;
  addAppStateChangeListener: (
    listener: (state: AppStatePayload) => void
  ) => Promise<NativeListenerHandle>;
  addPauseListener: (listener: () => void) => Promise<NativeListenerHandle>;
  addResumeListener: (listener: () => void) => Promise<NativeListenerHandle>;
}

const defaultAdapter: NativeAppPluginAdapter = {
  isNative: () => isNativePlatform(),
  async minimizeApp() {
    const { App } = await import("@capacitor/app");
    await App.minimizeApp();
  },
  async addBackButtonListener(listener) {
    const { App } = await import("@capacitor/app");
    return App.addListener("backButton", listener);
  },
  async addAppStateChangeListener(listener) {
    const { App } = await import("@capacitor/app");
    return App.addListener("appStateChange", listener);
  },
  async addPauseListener(listener) {
    const { App } = await import("@capacitor/app");
    return App.addListener("pause", listener);
  },
  async addResumeListener(listener) {
    const { App } = await import("@capacitor/app");
    return App.addListener("resume", listener);
  },
};

let activeAdapter: NativeAppPluginAdapter = defaultAdapter;

export function setNativeAppAdapterForTesting(
  adapter: NativeAppPluginAdapter | null
): void {
  activeAdapter = adapter ?? defaultAdapter;
}

export function getNativeAppAdapter(): NativeAppPluginAdapter {
  return activeAdapter;
}

export interface BackOverlayEntry {
  id: string;
  onDismiss: () => void;
  canDismiss?: () => boolean;
}

export interface ProtectedRouteEntry {
  id: string;
  onBack: () => boolean;
}

export type BackNavigationDecision =
  | { action: "dismiss_keyboard" }
  | { action: "dismiss_overlay"; overlayId: string }
  | { action: "absorb_overlay"; overlayId: string }
  | { action: "protected_route"; routeHandlerId: string }
  | { action: "navigate_back" }
  | { action: "navigate_fallback"; path: string }
  | { action: "minimize_app" };

const ROOT_EXIT_ROUTES = new Set(["/", "/dashboard", "/login", "/register"]);

const FALLBACK_PARENT_ROUTES: ReadonlyArray<{ prefix: string; fallback: string }> = [
  { prefix: "/workouts/", fallback: "/workouts" },
  { prefix: "/programs/", fallback: "/programs" },
  { prefix: "/coach/", fallback: "/coach" },
  { prefix: "/ai-coach", fallback: "/dashboard" },
  { prefix: "/activities/", fallback: "/activities" },
];

export function normalizeAppPath(pathname: string): string {
  if (!pathname) return "/";
  const stripped = pathname.split("?")[0]?.split("#")[0] || "/";
  if (stripped.length > 1 && stripped.endsWith("/")) {
    return stripped.slice(0, -1);
  }
  return stripped;
}

export function getHistoryIndex(): number | null {
  if (typeof window === "undefined" || !window.history) return null;
  const state = window.history.state as { idx?: unknown } | null;
  if (state && typeof state.idx === "number" && Number.isFinite(state.idx)) {
    return state.idx;
  }
  return null;
}

export function resolveFallbackRoute(pathname: string): string {
  const path = normalizeAppPath(pathname);
  for (const rule of FALLBACK_PARENT_ROUTES) {
    if (path.startsWith(rule.prefix)) {
      return rule.fallback;
    }
  }
  return "/dashboard";
}

export function resolveRouteBackDecision(params: {
  pathname: string;
  canGoBack: boolean;
  historyIdx: number | null;
}): BackNavigationDecision {
  const path = normalizeAppPath(params.pathname);
  const hasRouterHistory =
    params.historyIdx !== null ? params.historyIdx > 0 : params.canGoBack;

  if (ROOT_EXIT_ROUTES.has(path)) {
    if (params.historyIdx !== null && params.historyIdx > 0 && path !== "/dashboard") {
      return { action: "navigate_back" };
    }
    return { action: "minimize_app" };
  }

  if (hasRouterHistory) {
    return { action: "navigate_back" };
  }

  return {
    action: "navigate_fallback",
    path: resolveFallbackRoute(path),
  };
}

export interface BackButtonRouterBridge {
  getPathname: () => string;
  getHistoryIdx?: () => number | null;
  navigateBack: () => void;
  navigateTo: (path: string) => void;
  dismissKeyboard?: () => boolean;
}

export function createBackButtonCoordinator() {
  const overlays: BackOverlayEntry[] = [];
  const protectedRoutes: ProtectedRouteEntry[] = [];
  let routerBridge: BackButtonRouterBridge | null = null;
  let activeMountToken = 0;
  let listenerCleanup: (() => void) | null = null;

  function registerOverlay(entry: BackOverlayEntry): () => void {
    const existingIdx = overlays.findIndex((item) => item.id === entry.id);
    if (existingIdx >= 0) {
      overlays.splice(existingIdx, 1);
    }
    overlays.push(entry);

    return () => {
      const idx = overlays.findIndex((item) => item.id === entry.id);
      if (idx >= 0) {
        overlays.splice(idx, 1);
      }
    };
  }

  function registerProtectedRoute(entry: ProtectedRouteEntry): () => void {
    const existingIdx = protectedRoutes.findIndex((item) => item.id === entry.id);
    if (existingIdx >= 0) {
      protectedRoutes.splice(existingIdx, 1);
    }
    protectedRoutes.push(entry);

    return () => {
      const idx = protectedRoutes.findIndex((item) => item.id === entry.id);
      if (idx >= 0) {
        protectedRoutes.splice(idx, 1);
      }
    };
  }

  function setRouterBridge(bridge: BackButtonRouterBridge | null): void {
    routerBridge = bridge;
  }

  async function handleBackButton(
    event: BackButtonEvent = { canGoBack: false }
  ): Promise<BackNavigationDecision> {
    // 1. Dismiss soft keyboard first if currently open
    if (routerBridge?.dismissKeyboard?.()) {
      return { action: "dismiss_keyboard" };
    }

    // 2. Dismiss topmost open dialog / drawer / overlay
    if (overlays.length > 0) {
      const topOverlay = overlays[overlays.length - 1];
      if (topOverlay.canDismiss && !topOverlay.canDismiss()) {
        return { action: "absorb_overlay", overlayId: topOverlay.id };
      }
      topOverlay.onDismiss();
      return { action: "dismiss_overlay", overlayId: topOverlay.id };
    }

    // 3. Respect protected routes (e.g. active workout confirmation)
    if (protectedRoutes.length > 0) {
      const topProtected = protectedRoutes[protectedRoutes.length - 1];
      if (topProtected.onBack()) {
        return { action: "protected_route", routeHandlerId: topProtected.id };
      }
    }

    // 4. Context-aware nested navigation vs root minimize
    const pathname = routerBridge?.getPathname() ?? "/";
    const historyIdx = routerBridge?.getHistoryIdx
      ? routerBridge.getHistoryIdx()
      : getHistoryIndex();

    const decision = resolveRouteBackDecision({
      pathname,
      canGoBack: event.canGoBack,
      historyIdx,
    });

    if (decision.action === "navigate_back") {
      routerBridge?.navigateBack();
    } else if (decision.action === "navigate_fallback") {
      routerBridge?.navigateTo(decision.path);
    } else if (decision.action === "minimize_app") {
      try {
        await activeAdapter.minimizeApp();
      } catch {
        // Ignore platform minimize errors gracefully; never force exitApp().
      }
    }

    return decision;
  }

  function mountNativeListener(): () => void {
    if (!activeAdapter.isNative()) {
      return () => undefined;
    }

    // Prevent duplicate registrations (including under React StrictMode double mounts)
    if (listenerCleanup) {
      return listenerCleanup;
    }

    const token = ++activeMountToken;
    let disposed = false;
    let resolvedHandle: NativeListenerHandle | null = null;

    activeAdapter
      .addBackButtonListener((event) => {
        if (!disposed && token === activeMountToken) {
          void handleBackButton(event);
        }
      })
      .then((handle) => {
        if (disposed || token !== activeMountToken) {
          void Promise.resolve(handle.remove()).catch(() => undefined);
          return;
        }
        resolvedHandle = handle;
      })
      .catch(() => undefined);

    const cleanup = () => {
      if (disposed) return;
      disposed = true;
      if (listenerCleanup === cleanup) {
        listenerCleanup = null;
      }
      if (resolvedHandle) {
        const handleToRemove = resolvedHandle;
        resolvedHandle = null;
        void Promise.resolve(handleToRemove.remove()).catch(() => undefined);
      }
    };

    listenerCleanup = cleanup;
    return cleanup;
  }

  function resetForTesting(): void {
    overlays.length = 0;
    protectedRoutes.length = 0;
    routerBridge = null;
    if (listenerCleanup) {
      listenerCleanup();
      listenerCleanup = null;
    }
  }

  return {
    registerOverlay,
    registerProtectedRoute,
    setRouterBridge,
    handleBackButton,
    mountNativeListener,
    getOverlayCount: () => overlays.length,
    getProtectedRouteCount: () => protectedRoutes.length,
    resetForTesting,
  };
}

export const backButtonCoordinator = createBackButtonCoordinator();

export interface AppLifecycleCallbacks {
  onStateChange?: (isActive: boolean) => void;
  onPause?: () => void;
  onResume?: () => void;
}

/**
 * Subscribes safely to native Capacitor app lifecycle events (`appStateChange`,
 * `pause`, `resume`) with cancellation-safe cleanup under React StrictMode.
 * Falls back cleanly to `document.visibilitychange` on web/PWA.
 */
export function subscribeToAppLifecycle(callbacks: AppLifecycleCallbacks): () => void {
  let disposed = false;
  const handles: NativeListenerHandle[] = [];

  const attachHandle = (promise: Promise<NativeListenerHandle>) => {
    promise
      .then((handle) => {
        if (disposed) {
          void Promise.resolve(handle.remove()).catch(() => undefined);
          return;
        }
        handles.push(handle);
      })
      .catch(() => undefined);
  };

  if (activeAdapter.isNative()) {
    attachHandle(
      activeAdapter.addAppStateChangeListener((state) => {
        if (disposed) return;
        callbacks.onStateChange?.(Boolean(state.isActive));
      })
    );
    attachHandle(
      activeAdapter.addPauseListener(() => {
        if (disposed) return;
        callbacks.onPause?.();
      })
    );
    attachHandle(
      activeAdapter.addResumeListener(() => {
        if (disposed) return;
        callbacks.onResume?.();
      })
    );

    return () => {
      disposed = true;
      const toRemove = handles.splice(0, handles.length);
      for (const handle of toRemove) {
        void Promise.resolve(handle.remove()).catch(() => undefined);
      }
    };
  }

  if (typeof document === "undefined" || typeof document.addEventListener !== "function") {
    return () => undefined;
  }

  const handleVisibilityChange = () => {
    if (disposed) return;
    const isVisible = !document.hidden;
    callbacks.onStateChange?.(isVisible);
    if (isVisible) {
      callbacks.onResume?.();
    } else {
      callbacks.onPause?.();
    }
  };

  document.addEventListener("visibilitychange", handleVisibilityChange);
  return () => {
    disposed = true;
    document.removeEventListener("visibilitychange", handleVisibilityChange);
  };
}
