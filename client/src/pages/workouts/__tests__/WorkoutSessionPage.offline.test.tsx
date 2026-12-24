import React from "react";
import WorkoutSessionPage from "../WorkoutSessionPage";
import {
  getQueue,
  setSyncUserId,
  triggerSync,
  clearUserQueue,
} from "../../../lib/syncQueue";
import {
  updateWorkoutSession,
  completeWorkoutSession,
} from "../../../services/workoutSession.service";
import { queryClient } from "../../../lib/queryClient";
import toast from "react-hot-toast";
import type { WorkoutSession } from "../../../types";

const mockIdbStore = new Map<string, unknown>();

jest.mock("idb-keyval", () => ({
  get: jest.fn(async (key: string) => mockIdbStore.get(key)),
  set: jest.fn(async (key: string, val: unknown) => {
    mockIdbStore.set(key, val);
  }),
  del: jest.fn(async (key: string) => {
    mockIdbStore.delete(key);
  }),
}));

jest.mock("../../../services/api", () => ({
  getErrorMessage: (err: unknown) => (err instanceof Error ? err.message : "Request failed"),
}));

jest.mock("../../../services/workoutSession.service", () => ({
  getWorkoutSession: jest.fn(),
  updateWorkoutSession: jest.fn(),
  completeWorkoutSession: jest.fn(),
}));

let mockAuthUser: { id: string; name: string; email: string } | null = {
  id: "user-auth-1",
  name: "Alice",
  email: "alice@example.com",
};

jest.mock("../../../context/AuthContext", () => ({
  useAuth: () => ({
    user: mockAuthUser,
  }),
}));

const mockNavigate = jest.fn();

jest.mock("react-router-dom", () => ({
  useParams: () => ({ id: "session-101" }),
  useNavigate: () => mockNavigate,
}));

jest.mock("react-hot-toast", () => {
  const sharedToast = Object.assign(jest.fn(), {
    success: jest.fn(),
    error: jest.fn(),
  });
  return {
    __esModule: true,
    default: sharedToast,
    toast: sharedToast,
  };
});

jest.mock("../../../components/ui/Loader", () => ({
  __esModule: true,
  default: function MockLoader() {
    return null;
  },
}));

interface MutationHandlers<TArg> {
  mutationFn?: (arg: TArg) => Promise<unknown>;
  onError?: (err: unknown, arg: TArg) => Promise<void> | void;
}

const capturedUpdateHandlers: MutationHandlers<WorkoutSession> = {};
const capturedCompleteHandlers: MutationHandlers<void> = {};
let mockQuerySession: WorkoutSession | undefined;

jest.mock("../../../lib/queryClient", () => ({
  queryClient: {
    setQueryData: jest.fn(),
    invalidateQueries: jest.fn(),
    clear: jest.fn(),
  },
}));

jest.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({
    setQueryData: jest.fn(),
    invalidateQueries: jest.fn(),
  }),
  useQuery: () => ({
    data: mockQuerySession,
    isLoading: false,
    isError: false,
    error: null,
    refetch: jest.fn(),
  }),
  useMutation: (config: MutationHandlers<unknown>) => {
    const fnString = String(config.mutationFn ?? "");
    if (fnString.includes("updateWorkoutSession")) {
      Object.assign(capturedUpdateHandlers, config);
    } else if (fnString.includes("completeWorkoutSession")) {
      Object.assign(capturedCompleteHandlers, config);
    }
    return {
      mutate: jest.fn(),
      mutateAsync: jest.fn(),
      isPending: false,
    };
  },
}));

function makeSessionFixture(owner?: string | { _id?: string; id?: string }): WorkoutSession {
  const base: WorkoutSession & { user?: string | { _id?: string; id?: string } } = {
    id: "session-101",
    workoutId: "workout-1",
    workoutName: "Push Day",
    startedAt: "2026-12-13T08:00:00.000Z",
    status: "in_progress",
    updatedAt: "2026-12-13T08:05:00.000Z",
    createdAt: "2026-12-13T08:00:00.000Z",
    exercises: [
      {
        exerciseId: "ex-1",
        exerciseName: "Bench Press",
        order: 0,
        sets: [{ setNumber: 1, targetReps: 8, targetWeight: 60, completed: true }],
      },
    ],
  };
  if (owner !== undefined) {
    base.user = owner;
  }
  return base;
}

function mountWorkoutSessionPage() {
  const states: unknown[] = [];
  const refs: Array<{ current: unknown }> = [];
  let effectPass = 0;

  const origUseState = React.useState;
  const origUseEffect = React.useEffect;
  const origUseRef = React.useRef;
  const origUseSyncExternalStore = React.useSyncExternalStore;

  function render(): void {
    let stateIdx = 0;
    let refIdx = 0;
    const pendingEffects: Array<() => void | (() => void)> = [];

    React.useSyncExternalStore = (<T,>(
      _subscribe: (onStoreChange: () => void) => () => void,
      getSnapshot: () => T
    ): T => getSnapshot()) as typeof React.useSyncExternalStore;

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

    React.useEffect = ((effect: () => void | (() => void)) => {
      if (effectPass === 0) {
        pendingEffects.push(effect);
      }
    }) as typeof React.useEffect;

    try {
      WorkoutSessionPage();
      if (effectPass === 0) {
        effectPass++;
        for (const eff of pendingEffects) {
          eff();
        }
      }
    } finally {
      React.useState = origUseState;
      React.useEffect = origUseEffect;
      React.useRef = origUseRef;
      React.useSyncExternalStore = origUseSyncExternalStore;
    }
  }

  // Render once to sync localSession via useEffect, then re-render with populated localSession
  render();
  render();
}

describe("WorkoutSessionPage — Authenticated Offline Queue User Attribution & Isolation", () => {
  const originalNavigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, "navigator");

  beforeEach(async () => {
    jest.clearAllMocks();
    mockIdbStore.clear();
    Object.defineProperty(globalThis, "navigator", {
      value: {
        onLine: false,
        locks: {
          request: jest.fn(
            async (
              _name: string,
              _opts: unknown,
              cb: (lock: { name: string } | null) => Promise<void>
            ) => cb({ name: "bodyforge-sync-lock" })
          ),
        },
      },
      configurable: true,
      writable: true,
    });
    mockAuthUser = { id: "user-auth-1", name: "Alice", email: "alice@example.com" };
    mockQuerySession = makeSessionFixture();
    await clearUserQueue("user-auth-1");
    await clearUserQueue("user-other-2");
    await clearUserQueue("session-owner-9");
    setSyncUserId("user-auth-1");
  });

  afterEach(() => {
    setSyncUserId(null);
    if (originalNavigatorDescriptor) {
      Object.defineProperty(globalThis, "navigator", originalNavigatorDescriptor);
    } else {
      delete (globalThis as { navigator?: unknown }).navigator;
    }
  });

  it("queues update and complete mutations with the authenticated user.id (never 'unknown') and blocks replay for another user", async () => {
    mountWorkoutSessionPage();

    expect(capturedUpdateHandlers.onError).toBeDefined();
    expect(capturedCompleteHandlers.onError).toBeDefined();

    await capturedUpdateHandlers.onError?.(new Error("offline"), mockQuerySession!);
    await capturedCompleteHandlers.onError?.(new Error("offline"));

    let queue = await getQueue();
    expect(queue).toHaveLength(2);
    expect(queue[0].type).toBe("update");
    expect(queue[0].userId).toBe("user-auth-1");
    expect(queue[1].type).toBe("complete");
    expect(queue[1].userId).toBe("user-auth-1");
    expect(queue.some((item) => item.userId === "unknown")).toBe(false);

    // Switch active sync user to another user while online: queued items for user-auth-1 must NOT execute
    Object.defineProperty(globalThis.navigator, "onLine", { value: true, configurable: true });
    setSyncUserId("user-other-2");
    triggerSync();
    await new Promise((resolve) => setTimeout(resolve, 180));

    expect(updateWorkoutSession).not.toHaveBeenCalled();
    expect(completeWorkoutSession).not.toHaveBeenCalled();

    queue = await getQueue();
    expect(queue).toHaveLength(2);
    expect(queue.every((item) => item.userId === "user-auth-1")).toBe(true);

    // Restore authenticated user-auth-1: queued mutations execute in order
    (updateWorkoutSession as jest.Mock).mockResolvedValueOnce({
      ...mockQuerySession,
      updatedAt: "2026-12-13T08:06:00.000Z",
    });
    (completeWorkoutSession as jest.Mock).mockResolvedValueOnce({ newPersonalRecords: [] });

    setSyncUserId("user-auth-1");
    triggerSync();
    await new Promise((resolve) => setTimeout(resolve, 180));

    expect(updateWorkoutSession).toHaveBeenCalledTimes(1);
    expect(completeWorkoutSession).toHaveBeenCalledWith(
      "session-101",
      expect.any(String),
      "2026-12-13T08:06:00.000Z"
    );
    expect(queryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: ["analytics"] });
    expect(queryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: ["programs"] });
    expect(await getQueue()).toHaveLength(0);
  });

  it("uses session.user fallback when auth context user is temporarily unavailable and refuses 'unknown' when no user ID exists", async () => {
    mockAuthUser = null;
    mockQuerySession = makeSessionFixture({ _id: "session-owner-9" });
    mountWorkoutSessionPage();

    await capturedUpdateHandlers.onError?.(new Error("offline"), mockQuerySession);
    let queue = await getQueue();
    expect(queue).toHaveLength(1);
    expect(queue[0].userId).toBe("session-owner-9");

    // Clear queue and test session with neither auth user nor session.user
    await clearUserQueue("session-owner-9");
    mockQuerySession = makeSessionFixture(undefined);
    mountWorkoutSessionPage();

    await capturedUpdateHandlers.onError?.(new Error("offline"), mockQuerySession);
    await capturedCompleteHandlers.onError?.(new Error("offline"));

    queue = await getQueue();
    expect(queue).toHaveLength(0);
    expect(toast.error).toHaveBeenCalled();
  });

  it("preserves optional per-set RIR inside the offline mutation queue", async () => {
    setSyncUserId("user-auth-1");
    mockQuerySession = {
      ...makeSessionFixture("user-auth-1"),
      exercises: [
        {
          exerciseName: "Bench Press",
          plannedSets: 2,
          plannedReps: 8,
          plannedWeight: 80,
          sets: [
            { setNumber: 1, weight: 80, reps: 8, completed: true, rir: 0 },
            { setNumber: 2, weight: 80, reps: 7, completed: true, rir: 2 },
          ],
        },
      ],
    };

    mountWorkoutSessionPage();
    await capturedUpdateHandlers.onError?.(new Error("offline"), mockQuerySession);

    const queue = await getQueue();
    expect(queue).toHaveLength(1);
    expect(queue[0].payload.exercises[0].sets).toEqual([
      { setNumber: 1, weight: 80, reps: 8, completed: true, rir: 0 },
      { setNumber: 2, weight: 80, reps: 7, completed: true, rir: 2 },
    ]);
  });

  it("preserves executionOrder metadata across offline queueing and coalescing", async () => {
    setSyncUserId("user-auth-1");
    const firstOfflineUpdate: WorkoutSession = {
      ...makeSessionFixture("user-auth-1"),
      updatedAt: "2026-12-13T08:05:00.000Z",
      exercises: [
        {
          exerciseName: "Bench Press",
          plannedSets: 2,
          plannedReps: 8,
          plannedWeight: 80,
          sets: [],
        },
        {
          exerciseName: "Shoulder Press",
          plannedSets: 2,
          plannedReps: 10,
          plannedWeight: 40,
          executionOrder: 1,
          sets: [{ setNumber: 1, weight: 40, reps: 10, completed: true }],
        },
      ],
    };
    const secondOfflineUpdate: WorkoutSession = {
      ...firstOfflineUpdate,
      updatedAt: "2026-12-13T08:06:00.000Z",
      exercises: [
        {
          ...firstOfflineUpdate.exercises[0],
          executionOrder: 2,
          sets: [{ setNumber: 1, weight: 80, reps: 8, completed: true }],
        },
        firstOfflineUpdate.exercises[1],
      ],
    };

    mockQuerySession = firstOfflineUpdate;
    mountWorkoutSessionPage();

    await capturedUpdateHandlers.onError?.(new Error("offline"), firstOfflineUpdate);
    await capturedUpdateHandlers.onError?.(new Error("offline"), secondOfflineUpdate);

    const queue = await getQueue();
    expect(queue).toHaveLength(1);
    expect(queue[0].expectedUpdatedAt).toBe("2026-12-13T08:05:00.000Z");
    expect(queue[0].payload.exercises.map((ex: { executionOrder?: number }) => ex.executionOrder)).toEqual([
      2,
      1,
    ]);
  });
});
