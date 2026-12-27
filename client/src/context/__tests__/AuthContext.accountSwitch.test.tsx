import React from "react";
import axios, { type AxiosAdapter, type AxiosResponse, type InternalAxiosRequestConfig } from "axios";
import {
  applyAuthAndFormDataHeaders,
  getErrorMessage,
  resolveAuthTokenForRequest,
  shouldHandleGlobalUnauthorized,
} from "../../services/apiHelpers";

const memoryIdb = new Map<string, unknown>();

let mockUnauthorizedHandler: (() => Promise<void> | void) | null = null;
const testApi = axios.create({
  baseURL: "http://localhost:5000",
  headers: { "Content-Type": "application/json" },
});
testApi.interceptors.request.use((config) => {
  const storageToken = typeof localStorage !== "undefined" ? localStorage.getItem("token") : null;
  return applyAuthAndFormDataHeaders(config, resolveAuthTokenForRequest(config, storageToken));
});
testApi.interceptors.response.use(
  (response) => response,
  async (error) => {
    if (shouldHandleGlobalUnauthorized(error)) {
      if (typeof localStorage !== "undefined") {
        localStorage.removeItem("token");
      }
      await mockUnauthorizedHandler?.();
    }
    return Promise.reject(error);
  }
);

jest.mock("../../services/api", () => ({
  get api() {
    return testApi;
  },
  getErrorMessage: (err: unknown) => getErrorMessage(err),
  registerUnauthorizedHandler: (handler: (() => Promise<void> | void) | null) => {
    mockUnauthorizedHandler = handler;
  },
}));

jest.mock("idb-keyval", () => ({
  get: jest.fn(async (key: string) => memoryIdb.get(key)),
  set: jest.fn(async (key: string, val: unknown) => {
    memoryIdb.set(key, JSON.parse(JSON.stringify(val)));
  }),
  del: jest.fn(async (key: string) => {
    memoryIdb.delete(key);
  }),
}));

jest.mock("../../config/apiConfig", () => ({
  resolveApiBaseUrl: () => "http://localhost:5000",
}));

jest.mock("react-hot-toast", () => ({
  __esModule: true,
  default: Object.assign(jest.fn(), {
    success: jest.fn(),
    error: jest.fn(),
    loading: jest.fn(),
    dismiss: jest.fn(),
  }),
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
    invalidateQueries: jest.fn(async () => undefined),
  },
}));

jest.mock("../../lib/queryPersister", () => ({
  clearBodyForgeCache: jest.fn(async () => undefined),
}));

jest.mock("../../lib/syncQueue", () => ({
  clearUserQueue: jest.fn(async () => undefined),
  setSyncUserId: jest.fn(),
}));

jest.mock("../../services/nativeApp.service", () => ({
  subscribeToAppLifecycle: () => () => undefined,
}));

import { AuthProvider } from "../AuthContext";
import { api } from "../../services/api";
import { loginUser, registerUser } from "../../services/auth.service";
import { getProfile } from "../../services/user.service";
import {
  enqueueCreateNutritionEntry,
  flushNutritionOutbox,
  getNutritionOutboxKey,
  getNutritionOutboxSnapshot,
  resetNutritionOutboxForTesting,
  setNutritionSyncUserId,
} from "../../lib/nutritionOutbox";

interface AuthContextSnapshot {
  user: { id: string; name: string; email: string } | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<void>;
  logout: () => void;
}

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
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
        pendingEffects.push({ idx: pendingEffects.length, effect });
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

  return {
    render,
    unmount: () => cleanups.forEach((fn) => fn?.()),
  };
}

function getAuthHeader(config: InternalAxiosRequestConfig): string | undefined {
  const raw =
    typeof config.headers?.get === "function"
      ? config.headers.get("Authorization")
      : config.headers?.Authorization;
  return typeof raw === "string" ? raw : undefined;
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe("AuthContext + nutritionOutbox — Cross-Account JWT Race & 401 Isolation", () => {
  const originalLocalStorageDescriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const originalAdapter = api.defaults.adapter;
  let memoryStorage: Storage;

  beforeEach(() => {
    jest.clearAllMocks();
    memoryIdb.clear();
    resetNutritionOutboxForTesting();
    memoryStorage = createMemoryStorage();
    Object.defineProperty(globalThis, "localStorage", {
      value: memoryStorage,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(navigator, "onLine", {
      configurable: true,
      value: true,
    });
    Object.defineProperty(navigator, "locks", {
      configurable: true,
      value: undefined,
    });
  });

  afterEach(() => {
    api.defaults.adapter = originalAdapter;
    if (originalLocalStorageDescriptor) {
      Object.defineProperty(globalThis, "localStorage", originalLocalStorageDescriptor);
    } else {
      delete (globalThis as { localStorage?: unknown }).localStorage;
    }
  });

  it("never sends User A's pending nutrition entries with User B's JWT on direct login() without logout", async () => {
    const wireRequests: Array<{ auth: string | undefined; foodName: string }> = [];
    let releaseUserARequest!: () => void;
    let userARequestStarted!: () => void;
    let blockFirstUserAChicken = true;
    const userAStartedPromise = new Promise<void>((res) => {
      userARequestStarted = res;
    });

    api.defaults.adapter = (async (config: InternalAxiosRequestConfig) => {
      const body = typeof config.data === "string" ? JSON.parse(config.data) : config.data;
      const auth = getAuthHeader(config);
      wireRequests.push({ auth, foodName: body.foodName });

      if (body.foodName === "User A Chicken" && blockFirstUserAChicken) {
        blockFirstUserAChicken = false;
        userARequestStarted();
        await new Promise<void>((resolve, reject) => {
          releaseUserARequest = resolve;
          config.signal?.addEventListener?.("abort", () => {
            reject(Object.assign(new Error("canceled"), { code: "ERR_CANCELED", name: "CanceledError" }));
          });
        });
      }

      const response: AxiosResponse = {
        status: 201,
        statusText: "Created",
        headers: {},
        config,
        data: {
          success: true,
          data: {
            _id: `srv-${body.foodName}`,
            date: body.date,
            foodName: body.foodName,
            calories: 200,
            protein: 20,
            carbs: 10,
            fat: 5,
          },
        },
      };
      return response;
    }) as AxiosAdapter;

    memoryStorage.setItem("token", "jwt-user-a");
    (getProfile as jest.Mock).mockResolvedValueOnce({
      id: "user-a",
      name: "User A",
      email: "a@example.com",
    });

    const harness = createAuthHarness();
    harness.render();
    await flushMicrotasks();

    // Queue TWO records for User A so a second dispatch would happen right after the first settles.
    const a1 = await enqueueCreateNutritionEntry({
      userId: "user-a",
      date: "2026-12-25",
      item: { foodName: "User A Chicken", quantity: 100, unit: "g" },
    });
    const a2 = await enqueueCreateNutritionEntry({
      userId: "user-a",
      date: "2026-12-25",
      item: { foodName: "User A Rice", quantity: 100, unit: "g" },
    });

    await userAStartedPromise;

    // Directly log in as User B WITHOUT calling logout() first!
    (loginUser as jest.Mock).mockResolvedValueOnce({
      token: "jwt-user-b",
      user: { id: "user-b", name: "User B", email: "b@example.com" },
    });
    const auth = harness.render();
    await auth.login("b@example.com", "pw-b");

    // In case adapter ignored abort, release User A too (must still never carry User B JWT).
    releaseUserARequest?.();
    await flushMicrotasks();

    // Enqueue and sync a record for User B.
    const b1 = await enqueueCreateNutritionEntry({
      userId: "user-b",
      date: "2026-12-25",
      item: { foodName: "User B Eggs", quantity: 2, unit: "piece" },
    });
    await flushNutritionOutbox();

    // CRITICAL INVARIANT: No User A food ever carried User B's JWT.
    for (const req of wireRequests) {
      if (req.foodName.startsWith("User A")) {
        expect(req.auth).toBe("Bearer jwt-user-a");
      }
      if (req.foodName.startsWith("User B")) {
        expect(req.auth).toBe("Bearer jwt-user-b");
      }
    }

    // User B only sees User B's synced record.
    expect(getNutritionOutboxSnapshot().userId).toBe("user-b");
    expect(getNutritionOutboxSnapshot().records.map((r) => r.id)).toEqual([b1.id]);
    expect(getNutritionOutboxSnapshot().records[0].status).toBe("synced");

    // User A's records remain isolated and recoverable in User A's durable IDB store (zero stuck lease).
    const storedA = memoryIdb.get(getNutritionOutboxKey("user-a")) as {
      records: Array<{ id: string; status: string; leaseOwner: string | null }>;
    };
    const recA1 = storedA.records.find((r) => r.id === a1.id)!;
    const recA2 = storedA.records.find((r) => r.id === a2.id)!;
    expect(recA1.status).toBe("queued");
    expect(recA1.leaseOwner).toBeNull();
    expect(recA2.status).toBe("queued");
    expect(recA2.leaseOwner).toBeNull();

    // Re-authenticating User A recovers and syncs both entries with User A's JWT.
    memoryStorage.setItem("token", "jwt-user-a-2");
    await setNutritionSyncUserId("user-a", { canSync: true });
    await flushNutritionOutbox();
    expect(getNutritionOutboxSnapshot().records.every((r) => r.status === "synced")).toBe(true);
    harness.unmount();
  });

  it("never sends User A's pending nutrition entries with User B's JWT on direct register() without logout", async () => {
    const wireRequests: Array<{ auth: string | undefined; foodName: string }> = [];
    let userARequestStarted!: () => void;
    const userAStartedPromise = new Promise<void>((res) => {
      userARequestStarted = res;
    });

    api.defaults.adapter = (async (config: InternalAxiosRequestConfig) => {
      const body = typeof config.data === "string" ? JSON.parse(config.data) : config.data;
      wireRequests.push({ auth: getAuthHeader(config), foodName: body.foodName });

      if (body.foodName === "User A Oats") {
        userARequestStarted();
        await new Promise<void>((_resolve, reject) => {
          config.signal?.addEventListener?.("abort", () => {
            reject(Object.assign(new Error("canceled"), { code: "ERR_CANCELED", name: "CanceledError" }));
          });
        });
      }

      return {
        status: 201,
        statusText: "Created",
        headers: {},
        config,
        data: {
          success: true,
          data: { _id: `srv-${body.foodName}`, date: body.date, foodName: body.foodName },
        },
      } as AxiosResponse;
    }) as AxiosAdapter;

    memoryStorage.setItem("token", "jwt-user-a");
    (getProfile as jest.Mock).mockResolvedValueOnce({
      id: "user-a",
      name: "User A",
      email: "a@example.com",
    });

    const harness = createAuthHarness();
    harness.render();
    await flushMicrotasks();

    await enqueueCreateNutritionEntry({
      userId: "user-a",
      date: "2026-12-25",
      item: { foodName: "User A Oats", quantity: 50, unit: "g" },
    });
    await userAStartedPromise;

    (registerUser as jest.Mock).mockResolvedValueOnce({
      token: "jwt-user-new",
      user: { id: "user-new", name: "User New", email: "new@example.com" },
    });
    const auth = harness.render();
    await auth.register("User New", "new@example.com", "pw-new");

    await enqueueCreateNutritionEntry({
      userId: "user-new",
      date: "2026-12-25",
      item: { foodName: "User New Shake", quantity: 1, unit: "scoop" },
    });
    await flushNutritionOutbox();

    for (const req of wireRequests) {
      if (req.foodName.startsWith("User A")) {
        expect(req.auth).toBe("Bearer jwt-user-a");
      }
      if (req.foodName.startsWith("User New")) {
        expect(req.auth).toBe("Bearer jwt-user-new");
      }
    }
    expect(getNutritionOutboxSnapshot().userId).toBe("user-new");
    expect(getNutritionOutboxSnapshot().records).toHaveLength(1);
    expect(getNutritionOutboxSnapshot().records[0].status).toBe("synced");
    harness.unmount();
  });

  it("handles 401 on outbox sync without wiping session or leaving a 30s lease, while normal 401 still invokes unauthorizedHandler", async () => {
    memoryStorage.setItem("token", "expired-jwt-a");
    (getProfile as jest.Mock).mockResolvedValueOnce({
      id: "user-a",
      name: "User A",
      email: "a@example.com",
    });

    const harness = createAuthHarness();
    harness.render();
    await flushMicrotasks();

    api.defaults.adapter = (async (config: InternalAxiosRequestConfig) => {
      const error = Object.assign(new Error("Unauthorized"), {
        isAxiosError: true,
        config,
        response: {
          status: 401,
          statusText: "Unauthorized",
          headers: {},
          config,
          data: { message: "Token expired" },
        },
      });
      throw error;
    }) as AxiosAdapter;

    // 1. Outbox request receives 401 -> opts out of hard redirect, sets authRequired, keeps record queued with null lease.
    const item = await enqueueCreateNutritionEntry({
      userId: "user-a",
      date: "2026-12-25",
      item: { foodName: "Curd", quantity: 100, unit: "g" },
    });
    await flushNutritionOutbox();

    const snap = getNutritionOutboxSnapshot();
    expect(snap.authRequired).toBe(true);
    expect(memoryStorage.getItem("token")).toBe("expired-jwt-a"); // Not wiped by background outbox 401.
    const rec = snap.records.find((r) => r.id === item.id)!;
    expect(rec.status).toBe("queued");
    expect(rec.leaseOwner).toBeNull();
    expect(rec.leaseExpiresAt).toBeNull();
    expect(rec.lastErrorCode).toBe("AUTH_REQUIRED");

    // 2. Normal API request receiving 401 still clears auth through global unauthorizedHandler.
    await expect(api.get("/api/nutrition?date=2026-12-25")).rejects.toThrow();
    await flushMicrotasks();
    expect(memoryStorage.getItem("token")).toBeNull();
    harness.unmount();
  });

  it("restores User A's nutrition outbox and query cache when direct login() or register() fails", async () => {
    memoryStorage.setItem("token", "jwt-user-a");
    (getProfile as jest.Mock).mockResolvedValueOnce({
      id: "user-a",
      name: "User A",
      email: "a@example.com",
    });

    const harness = createAuthHarness();
    harness.render();
    await flushMicrotasks();

    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    const queued = await enqueueCreateNutritionEntry({
      userId: "user-a",
      date: "2026-12-28",
      item: { foodName: "Oats", quantity: 50, unit: "g" },
    });

    // Failed login() restores User A cleanly without losing token or queued record.
    (loginUser as jest.Mock).mockRejectedValueOnce(new Error("Invalid credentials"));
    const auth = harness.render();
    await expect(auth.login("b@example.com", "wrong")).rejects.toThrow("Invalid credentials");
    expect(memoryStorage.getItem("token")).toBe("jwt-user-a");
    expect(getNutritionOutboxSnapshot().userId).toBe("user-a");
    expect(getNutritionOutboxSnapshot().canSync).toBe(true);
    expect(getNutritionOutboxSnapshot().records.map((r) => r.id)).toEqual([queued.id]);

    // Failed register() also restores User A cleanly.
    (registerUser as jest.Mock).mockRejectedValueOnce(new Error("Email already in use"));
    await expect(auth.register("User B", "b@example.com", "pw-b")).rejects.toThrow(
      "Email already in use"
    );
    expect(memoryStorage.getItem("token")).toBe("jwt-user-a");
    expect(getNutritionOutboxSnapshot().userId).toBe("user-a");
    expect(getNutritionOutboxSnapshot().canSync).toBe(true);
    expect(getNutritionOutboxSnapshot().records.map((r) => r.id)).toEqual([queued.id]);

    // If authRequired was true before a failed re-auth attempt, authRequired stays true (never prematurely cleared).
    api.defaults.adapter = (async (config: InternalAxiosRequestConfig) => {
      throw Object.assign(new Error("Unauthorized"), {
        isAxiosError: true,
        config,
        response: { status: 401, statusText: "Unauthorized", headers: {}, config, data: {} },
      });
    }) as AxiosAdapter;
    Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
    await flushNutritionOutbox();
    expect(getNutritionOutboxSnapshot().authRequired).toBe(true);

    (loginUser as jest.Mock).mockRejectedValueOnce(new Error("Wrong password"));
    await expect(auth.login("a@example.com", "wrong")).rejects.toThrow("Wrong password");
    expect(memoryStorage.getItem("token")).toBe("jwt-user-a");
    expect(getNutritionOutboxSnapshot().userId).toBe("user-a");
    expect(getNutritionOutboxSnapshot().authRequired).toBe(true);
    expect(getNutritionOutboxSnapshot().records.map((r) => r.id)).toEqual([queued.id]);
    harness.unmount();
  });
});
