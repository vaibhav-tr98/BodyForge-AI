import React from "react";
import { AxiosError, AxiosHeaders, type AxiosResponse, type InternalAxiosRequestConfig } from "axios";
import { AuthProvider } from "../AuthContext";
import { loginUser, registerUser } from "../../services/auth.service";
import { getProfile } from "../../services/user.service";
import { queryClient } from "../../lib/queryClient";
import { clearBodyForgeCache } from "../../lib/queryPersister";
import { clearUserQueue, setSyncUserId } from "../../lib/syncQueue";
import {
  prepareNutritionOutboxAccountTransition,
  setNutritionSyncUserId,
} from "../../lib/nutritionOutbox";

let registeredUnauthorizedHandler: (() => Promise<void> | void) | null = null;

jest.mock("../../services/api", () => ({
  registerUnauthorizedHandler: (handler: (() => Promise<void> | void) | null) => {
    registeredUnauthorizedHandler = handler;
  },
}));

jest.mock("../../services/auth.service", () => ({
  loginUser: jest.fn(),
  registerUser: jest.fn(),
}));

jest.mock("../../services/user.service", () => ({
  getProfile: jest.fn(),
}));

jest.mock("../../lib/queryClient", () => ({
  queryClient: {
    clear: jest.fn(),
  },
}));

jest.mock("../../lib/queryPersister", () => ({
  clearBodyForgeCache: jest.fn(async () => undefined),
}));

jest.mock("../../lib/syncQueue", () => ({
  clearUserQueue: jest.fn(async () => undefined),
  setSyncUserId: jest.fn(),
}));

jest.mock("../../lib/nutritionOutbox", () => ({
  getNutritionOutboxSnapshot: jest.fn(() => ({
    userId: null,
    canSync: false,
    authRequired: false,
  })),
  prepareNutritionOutboxAccountTransition: jest.fn(async () => undefined),
  setNutritionSyncUserId: jest.fn(async () => undefined),
}));

interface AuthContextSnapshot {
  user: { id: string; name: string; email: string } | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<void>;
  logout: () => void;
  refreshUser: () => Promise<void>;
}

function makeAxiosStatusError(status: number): AxiosError {
  const headers = new AxiosHeaders();
  const config: InternalAxiosRequestConfig = { headers };
  const response: AxiosResponse = {
    status,
    statusText: `HTTP ${status}`,
    headers,
    config,
    data: { message: `Status ${status}` },
  };
  return new AxiosError(`Request failed with status code ${status}`, undefined, config, undefined, response);
}

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: () => {
      store.clear();
    },
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    removeItem: (key: string) => {
      store.delete(key);
    },
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
  };
}

function createAuthHarness() {
  const states: unknown[] = [];
  const refs: Array<{ current: unknown }> = [];
  const cleanups: Array<(() => void) | undefined> = [];
  let mounted = false;

  const origUseState = React.useState;
  const origUseEffect = React.useEffect;
  const origUseCallback = React.useCallback;
  const origUseRef = React.useRef;

  function render(): AuthContextSnapshot {
    let stateIdx = 0;
    let refIdx = 0;
    const pendingEffects: Array<{ idx: number; effect: () => void | (() => void) }> = [];

    React.useState = (<T,>(init: T | (() => T)): [T, React.Dispatch<React.SetStateAction<T>>] => {
      const idx = stateIdx++;
      if (!(idx in states)) {
        states[idx] = typeof init === "function" ? (init as () => T)() : init;
      }
      const setter: React.Dispatch<React.SetStateAction<T>> = (next) => {
        const current = states[idx] as T;
        states[idx] = typeof next === "function" ? (next as (prev: T) => T)(current) : next;
      };
      return [states[idx] as T, setter];
    }) as typeof React.useState;

    React.useRef = (<T,>(init: T): React.MutableRefObject<T> => {
      const idx = refIdx++;
      if (!(idx in refs)) {
        refs[idx] = { current: init };
      }
      return refs[idx] as React.MutableRefObject<T>;
    }) as typeof React.useRef;

    React.useCallback = (<T extends (...args: never[]) => unknown>(fn: T): T => fn) as typeof React.useCallback;

    React.useEffect = ((effect: () => void | (() => void)) => {
      if (!mounted) {
        const effectIdx = pendingEffects.length;
        pendingEffects.push({ idx: effectIdx, effect });
      }
    }) as typeof React.useEffect;

    try {
      const element = AuthProvider({ children: null }) as React.ReactElement<{
        value: AuthContextSnapshot;
      }>;
      if (!mounted) {
        mounted = true;
        for (const item of pendingEffects) {
          const cleanup = item.effect();
          cleanups[item.idx] = typeof cleanup === "function" ? cleanup : undefined;
        }
      }
      return element.props.value;
    } finally {
      React.useState = origUseState;
      React.useEffect = origUseEffect;
      React.useCallback = origUseCallback;
      React.useRef = origUseRef;
    }
  }

  function unmount() {
    for (const cleanup of cleanups) {
      cleanup?.();
    }
  }

  return { render, unmount };
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe("AuthContext — Session & Persisted Cache Isolation", () => {
  const originalLocalStorageDescriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  let memoryStorage: Storage;

  beforeEach(() => {
    jest.clearAllMocks();
    registeredUnauthorizedHandler = null;
    memoryStorage = createMemoryStorage();
    Object.defineProperty(globalThis, "localStorage", {
      value: memoryStorage,
      configurable: true,
      writable: true,
    });
  });

  afterEach(() => {
    if (originalLocalStorageDescriptor) {
      Object.defineProperty(globalThis, "localStorage", originalLocalStorageDescriptor);
    } else {
      delete (globalThis as { localStorage?: unknown }).localStorage;
    }
  });

  it("clears query and persisted caches before establishing a new session on login", async () => {
    const callOrder: string[] = [];
    (queryClient.clear as jest.Mock).mockImplementation(() => {
      callOrder.push("queryClient.clear");
    });
    (clearBodyForgeCache as jest.Mock).mockImplementation(async () => {
      callOrder.push("clearBodyForgeCache");
    });
    (loginUser as jest.Mock).mockImplementation(async () => {
      callOrder.push("loginUser");
      return {
        token: "jwt-user-2",
        user: { id: "user-2", name: "User Two", email: "two@example.com" },
      };
    });

    const harness = createAuthHarness();
    const initialAuth = harness.render();
    await flushMicrotasks();

    // Clear initial mount cleanup calls from record before measuring login ordering
    callOrder.length = 0;

    await initialAuth.login("two@example.com", "secret-pass");
    const afterLogin = harness.render();

    expect(callOrder).toEqual(["queryClient.clear", "clearBodyForgeCache", "loginUser"]);
    expect(memoryStorage.getItem("token")).toBe("jwt-user-2");
    expect(afterLogin.isAuthenticated).toBe(true);
    expect(afterLogin.user?.id).toBe("user-2");
    expect(setSyncUserId).toHaveBeenCalledWith("user-2");
    expect(prepareNutritionOutboxAccountTransition).toHaveBeenCalled();
    expect(setNutritionSyncUserId).toHaveBeenCalledWith("user-2", { canSync: true });
    harness.unmount();
  });

  it("clears token, React Query cache, persisted IndexedDB cache, and user sync state on logout", async () => {
    memoryStorage.setItem("token", "jwt-user-1");
    (getProfile as jest.Mock).mockResolvedValueOnce({
      id: "user-1",
      name: "User One",
      email: "one@example.com",
    });

    const harness = createAuthHarness();
    harness.render();
    await flushMicrotasks();
    const authenticated = harness.render();
    expect(authenticated.isAuthenticated).toBe(true);
    expect(authenticated.user?.id).toBe("user-1");

    jest.clearAllMocks();
    authenticated.logout();
    await flushMicrotasks();

    const afterLogout = harness.render();
    expect(memoryStorage.getItem("token")).toBeNull();
    expect(queryClient.clear).toHaveBeenCalledTimes(1);
    expect(clearBodyForgeCache).toHaveBeenCalledTimes(1);
    expect(clearUserQueue).toHaveBeenCalledWith("user-1");
    expect(setSyncUserId).toHaveBeenCalledWith(null);
    expect(afterLogout.user).toBeNull();
    expect(afterLogout.isAuthenticated).toBe(false);
    harness.unmount();
  });

  it.each([401, 403, 404])(
    "invalidates session and evicts cached user data on HTTP %i from getProfile",
    async (statusCode) => {
      memoryStorage.setItem("token", "stale-jwt");
      (getProfile as jest.Mock).mockRejectedValueOnce(makeAxiosStatusError(statusCode));

      const harness = createAuthHarness();
      harness.render();
      await flushMicrotasks();

      const afterReject = harness.render();
      expect(memoryStorage.getItem("token")).toBeNull();
      expect(queryClient.clear).toHaveBeenCalledTimes(1);
      expect(clearBodyForgeCache).toHaveBeenCalledTimes(1);
      expect(setSyncUserId).toHaveBeenCalledWith(null);
      expect(afterReject.user).toBeNull();
      expect(afterReject.isAuthenticated).toBe(false);
      expect(afterReject.isLoading).toBe(false);
      harness.unmount();
    }
  );

  it("invokes full cache and user sync cleanup through the registered global 401 unauthorized handler", async () => {
    (registerUser as jest.Mock).mockResolvedValueOnce({
      token: "jwt-user-reg",
      user: { id: "user-reg", name: "Registered", email: "reg@example.com" },
    });

    const harness = createAuthHarness();
    const auth = harness.render();
    await flushMicrotasks();

    await auth.register("Registered", "reg@example.com", "pw");
    harness.render();
    jest.clearAllMocks();

    expect(registeredUnauthorizedHandler).toBeDefined();
    await registeredUnauthorizedHandler?.();
    await flushMicrotasks();

    const after401 = harness.render();
    expect(memoryStorage.getItem("token")).toBeNull();
    expect(queryClient.clear).toHaveBeenCalledTimes(1);
    expect(clearBodyForgeCache).toHaveBeenCalledTimes(1);
    expect(clearUserQueue).toHaveBeenCalledWith("user-reg");
    expect(setSyncUserId).toHaveBeenCalledWith(null);
    expect(after401.isAuthenticated).toBe(false);
    expect(after401.user).toBeNull();
    harness.unmount();
  });

  it("retains intended offline token fallback without wiping token when profile fetch fails due to offline/network error", async () => {
    memoryStorage.setItem("token", "offline-valid-jwt");
    (getProfile as jest.Mock).mockRejectedValueOnce(new Error("Network Error"));

    const harness = createAuthHarness();
    harness.render();
    await flushMicrotasks();

    const afterNetworkError = harness.render();
    expect(afterNetworkError.isAuthenticated).toBe(true);
    expect(afterNetworkError.user).toBeNull();
    expect(afterNetworkError.isLoading).toBe(false);
    expect(memoryStorage.getItem("token")).toBe("offline-valid-jwt");
    expect(clearBodyForgeCache).not.toHaveBeenCalled();
    harness.unmount();
  });
});
