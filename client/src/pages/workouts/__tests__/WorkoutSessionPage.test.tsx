import React from "react";
import WorkoutSessionPage from "../WorkoutSessionPage";
import ProgressionTargetPreview from "../components/ProgressionTargetPreview";
import toast from "react-hot-toast";
import type { WorkoutSession } from "../../../types";

const mockNavigate = jest.fn();

jest.mock("react-router-dom", () => ({
  useParams: () => ({ id: "session-1" }),
  useNavigate: () => mockNavigate,
}));

jest.mock("../../../context/AuthContext", () => ({
  useAuth: () => ({
    user: { id: "user-1", name: "Alex", email: "alex@example.com" },
  }),
}));

jest.mock("../../../lib/syncQueue", () => ({
  useSessionSyncState: () => ({ pending: false, failed: false, conflict: false }),
  discardLocal: jest.fn(),
}));

jest.mock("../../../hooks/useVisualViewportKeyboard", () => ({
  useVisualViewportKeyboard: () => ({ isKeyboardOpen: false, keyboardHeight: 0 }),
}));

jest.mock("../../../services/api", () => ({
  getErrorMessage: (err: unknown) => (err instanceof Error ? err.message : "Request failed"),
}));

jest.mock("../../../services/workoutSession.service", () => ({
  getWorkoutSession: jest.fn(),
  updateWorkoutSession: jest.fn(),
  completeWorkoutSession: jest.fn(),
}));

jest.mock("../../../services/progression.service", () => ({
  getExerciseRecommendation: jest.fn(),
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

let mockSessionData: WorkoutSession | undefined;
let capturedUpdateMutate: jest.Mock;
let capturedUpdateMutateAsync: jest.Mock;
let capturedCompleteMutate: jest.Mock;
let mockUpdatePending = false;
let autoResolveUpdate = true;
let lastSettledCallback: (() => void) | undefined;
const mockSetQueryData = jest.fn();
const mockInvalidateQueries = jest.fn();

jest.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({
    setQueryData: mockSetQueryData,
    invalidateQueries: mockInvalidateQueries,
  }),
  useQuery: () => ({
    data: mockSessionData,
    isLoading: false,
    isError: false,
    error: null,
    refetch: jest.fn(),
  }),
  useMutation: (config: {
    mutationFn?: (arg: WorkoutSession) => Promise<unknown>;
    onSuccess?: (data: unknown, variables: WorkoutSession) => void;
  }) => {
    const fnString = String(config.mutationFn ?? "");
    if (fnString.includes("updateWorkoutSession")) {
      return {
        mutate: (arg: WorkoutSession, opts?: { onSettled?: () => void }) => {
          capturedUpdateMutate(arg);
          lastSettledCallback = opts?.onSettled;
          if (autoResolveUpdate) {
            const resolved = { ...arg, updatedAt: "2026-12-19T12:15:00.000Z" };
            config.onSuccess?.(resolved, arg);
            opts?.onSettled?.();
          }
        },
        mutateAsync: async (arg: WorkoutSession) => {
          capturedUpdateMutateAsync(arg);
          const resolved = { ...arg, updatedAt: "2026-12-19T12:15:00.000Z" };
          config.onSuccess?.(resolved, arg);
          return resolved;
        },
        isPending: mockUpdatePending,
      };
    }
    return {
      mutate: () => {
        capturedCompleteMutate();
      },
      mutateAsync: jest.fn(),
      isPending: false,
    };
  },
}));

interface ElementProps {
  id?: string;
  type?: string;
  role?: string;
  inputMode?: string;
  pattern?: string;
  value?: string | number;
  disabled?: boolean;
  className?: string;
  exerciseName?: string;
  plannedSets?: number;
  plannedReps?: number;
  variant?: string;
  "aria-label"?: string;
  "aria-invalid"?: boolean;
  "data-testid"?: string;
  "data-exercise-status"?: string;
  onPointerDown?: (event: { preventDefault: () => void }) => void;
  onMouseDown?: (event: { preventDefault: () => void }) => void;
  onFocus?: (event: { currentTarget: { select: () => void } }) => void;
  onChange?: (event: { target: { value: string } }) => void;
  onBlur?: () => void;
  onClick?: () => void | Promise<void>;
  children?: unknown;
}

function findElements(
  node: unknown,
  predicate: (el: React.ReactElement<ElementProps>) => boolean,
  acc: React.ReactElement<ElementProps>[] = []
): React.ReactElement<ElementProps>[] {
  if (!node) return acc;
  if (Array.isArray(node)) {
    for (const child of node) {
      findElements(child, predicate, acc);
    }
    return acc;
  }
  if (!React.isValidElement<ElementProps>(node)) {
    return acc;
  }
  if (predicate(node)) {
    acc.push(node);
  }
  return findElements(node.props.children, predicate, acc);
}

function getElementText(children: unknown): string {
  if (typeof children === "string" || typeof children === "number") {
    return String(children);
  }
  if (Array.isArray(children)) {
    return children.map(getElementText).join("");
  }
  if (React.isValidElement<ElementProps>(children)) {
    return getElementText(children.props.children);
  }
  return "";
}

function createSessionPageHarness() {
  const states: unknown[] = [];
  const refs: Array<{ current: unknown }> = [];
  let lastTree: React.ReactElement | null = null;

  const origUseState = React.useState;
  const origUseEffect = React.useEffect;
  const origUseRef = React.useRef;

  function render(): React.ReactElement {
    let stateIdx = 0;
    let refIdx = 0;
    const pendingEffects: Array<() => void | (() => void)> = [];

    React.useState = (<T,>(init: T | (() => T)): [T, React.Dispatch<React.SetStateAction<T>>] => {
      const idx = stateIdx++;
      if (!(idx in states)) {
        states[idx] = typeof init === "function" ? (init as () => T)() : init;
      }
      const setState: React.Dispatch<React.SetStateAction<T>> = (next) => {
        const current = states[idx] as T;
        states[idx] = typeof next === "function" ? (next as (prev: T) => T)(current) : next;
      };
      return [states[idx] as T, setState];
    }) as typeof React.useState;

    React.useRef = (<T,>(init: T): React.MutableRefObject<T> => {
      const idx = refIdx++;
      if (!(idx in refs)) {
        refs[idx] = { current: init };
      }
      return refs[idx] as React.MutableRefObject<T>;
    }) as typeof React.useRef;

    React.useEffect = ((effect: () => void | (() => void)) => {
      pendingEffects.push(effect);
    }) as typeof React.useEffect;

    try {
      lastTree = WorkoutSessionPage();
    } finally {
      React.useState = origUseState;
      React.useEffect = origUseEffect;
      React.useRef = origUseRef;
    }

    for (const effect of pendingEffects) {
      effect();
    }

    return lastTree;
  }

  return {
    render,
    getTree: () => lastTree,
    getByTestId: (testId: string) => {
      const tree = lastTree ?? render();
      return findElements(tree, (el) => el.props["data-testid"] === testId)[0];
    },
    getAllByTestIdPrefix: (prefix: string) => {
      const tree = lastTree ?? render();
      return findElements(
        tree,
        (el) => typeof el.props["data-testid"] === "string" && el.props["data-testid"].startsWith(prefix)
      );
    },
    getWeightInput: (setNumber: number, exerciseIndex = 0) => {
      const tree = lastTree ?? render();
      return findElements(
        tree,
        (el) =>
          el.type === "input" &&
          el.props["data-testid"] === `weight-input-${exerciseIndex}-${setNumber}`
      )[0];
    },
    getRepsInput: (setNumber: number, exerciseIndex = 0) => {
      const tree = lastTree ?? render();
      return findElements(
        tree,
        (el) =>
          el.type === "input" &&
          el.props["data-testid"] === `reps-input-${exerciseIndex}-${setNumber}`
      )[0];
    },
    getClearRepsButton: (setNumber: number, exerciseIndex = 0) => {
      const tree = lastTree ?? render();
      return findElements(
        tree,
        (el) =>
          el.type === "button" &&
          el.props["data-testid"] === `clear-reps-${exerciseIndex}-${setNumber}`
      )[0];
    },
    getRirToggle: (setNumber: number, exerciseIndex = 0) => {
      const tree = lastTree ?? render();
      return findElements(
        tree,
        (el) =>
          el.type === "button" &&
          el.props["data-testid"] === `toggle-rir-${exerciseIndex}-${setNumber}`
      )[0];
    },
    getRirInput: (setNumber: number, exerciseIndex = 0) => {
      const tree = lastTree ?? render();
      return findElements(
        tree,
        (el) =>
          el.type === "input" &&
          el.props["data-testid"] === `rir-input-${exerciseIndex}-${setNumber}`
      )[0];
    },
    getAddSetButton: (exerciseIndex = 0) => {
      const tree = lastTree ?? render();
      return findElements(
        tree,
        (el) =>
          el.type === "button" &&
          el.props["data-testid"] === `add-set-${exerciseIndex}`
      )[0];
    },
    getDialog: () => {
      const tree = lastTree ?? render();
      return findElements(tree, (el) => el.props.role === "dialog")[0];
    },
    getPreviousCell: (setNumber: number, exerciseIndex = 0) => {
      const tree = lastTree ?? render();
      return findElements(
        tree,
        (el) => el.props["data-testid"] === `previous-set-${exerciseIndex}-${setNumber}`
      )[0];
    },
    getCompleteButton: (setNumber: number, exerciseIndex = 0) => {
      const tree = lastTree ?? render();
      return findElements(
        tree,
        (el) =>
          el.type === "button" &&
          el.props["data-testid"] === `complete-set-${exerciseIndex}-${setNumber}`
      )[0];
    },
    getButtonByText: (text: string) => {
      const tree = lastTree ?? render();
      return findElements(
        tree,
        (el) => el.type === "button" && getElementText(el.props.children).trim() === text
      )[0];
    },
    getButtonByAriaLabel: (label: string) => {
      const tree = lastTree ?? render();
      return findElements(
        tree,
        (el) => el.type === "button" && el.props["aria-label"] === label
      )[0];
    },
  };
}

function buildSessionFixture(overrides?: Partial<WorkoutSession>): WorkoutSession {
  return {
    id: "session-1",
    workout: { _id: "w1", name: "Upper Pull" },
    startedAt: "2026-12-19T10:00:00.000Z",
    status: "active",
    createdAt: "2026-12-19T10:00:00.000Z",
    updatedAt: "2026-12-19T10:05:00.000Z",
    exercises: [
      {
        exerciseName: "Incline Dumbbell Curl",
        plannedSets: 3,
        plannedReps: 15,
        plannedWeight: 20.5,
        progressionInsight: {
          reason: "Maintain 20.5 kg and increase total reps.",
          previousWeight: 20.5,
          previousReps: 36,
          previousTotalReps: 36,
          previousSets: [
            { setNumber: 1, weight: 20.5, reps: 15 },
            { setNumber: 2, weight: 20.5, reps: 12 },
            { setNumber: 3, weight: 20.5, reps: 9 },
          ],
        },
        sets: [],
      },
      {
        exerciseName: "Pull Up",
        plannedSets: 3,
        plannedReps: 10,
        plannedWeight: 0,
        progressionInsight: {
          reason: "Great progress on reps.",
          previousWeight: 0,
          previousReps: 30,
          previousTotalReps: 30,
          previousSets: [
            { setNumber: 1, weight: 0, reps: 12 },
            { setNumber: 2, weight: 0, reps: 10 },
            { setNumber: 3, weight: 0, reps: 8 },
          ],
        },
        sets: [],
      },
    ],
    ...overrides,
  };
}

function buildSixExerciseSession(): WorkoutSession {
  return buildSessionFixture({
    workout: { _id: "w6", name: "Push Day" },
    exercises: [
      { exerciseName: "Bench Press", plannedSets: 2, plannedReps: 18, plannedWeight: 60, sets: [] },
      { exerciseName: "Incline Dumbbell Press", plannedSets: 2, plannedReps: 10, plannedWeight: 25, sets: [] },
      { exerciseName: "Cable Fly", plannedSets: 2, plannedReps: 15, plannedWeight: 12.5, sets: [] },
      { exerciseName: "Shoulder Press", plannedSets: 2, plannedReps: 12, plannedWeight: 40, sets: [] },
      { exerciseName: "Lateral Raise", plannedSets: 2, plannedReps: 15, plannedWeight: 8, sets: [] },
      { exerciseName: "Triceps Pushdown", plannedSets: 2, plannedReps: 15, plannedWeight: 20, sets: [] },
    ],
  });
}

describe("WorkoutSessionPage — Flexible Workspace, Progression, Reps Editing & Per-Set Performance", () => {
  const originalWindow = (globalThis as { window?: unknown }).window;
  const originalDocument = (globalThis as { document?: unknown }).document;
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");

  beforeEach(() => {
    jest.clearAllMocks();
    capturedUpdateMutate = jest.fn();
    capturedUpdateMutateAsync = jest.fn();
    capturedCompleteMutate = jest.fn();
    mockUpdatePending = false;
    autoResolveUpdate = true;
    lastSettledCallback = undefined;
    mockSessionData = buildSessionFixture();

    (globalThis as { window?: unknown }).window = {
      confirm: jest.fn(() => true),
    };
    Object.defineProperty(globalThis, "navigator", {
      value: { onLine: true },
      configurable: true,
      writable: true,
    });
  });

  afterEach(() => {
    if (originalWindow !== undefined) {
      (globalThis as { window?: unknown }).window = originalWindow;
    } else {
      delete (globalThis as { window?: unknown }).window;
    }
    if (originalDocument !== undefined) {
      (globalThis as { document?: unknown }).document = originalDocument;
    } else {
      delete (globalThis as { document?: unknown }).document;
    }
    if (originalNavigator) {
      Object.defineProperty(globalThis, "navigator", originalNavigator);
    } else {
      delete (globalThis as { navigator?: unknown }).navigator;
    }
  });

  describe("Flexible Workout Workspace & Execution Order", () => {
    it("renders all planned exercises simultaneously without Previous/Next wizard buttons and includes exactly one RestTimer", () => {
      mockSessionData = buildSixExerciseSession();
      const harness = createSessionPageHarness();
      const tree = harness.render();

      expect(harness.getButtonByAriaLabel("Previous exercise")).toBeUndefined();
      expect(harness.getButtonByAriaLabel("Next exercise")).toBeUndefined();

      for (let i = 0; i < 6; i++) {
        const card = harness.getByTestId(`exercise-card-${i}`);
        expect(card).toBeDefined();
        expect(card.props["data-exercise-status"]).toBe("not_started");
        expect(getElementText(harness.getByTestId(`exercise-order-${i}`).props.children)).toBe(
          `Planned #${i + 1}`
        );
        expect(getElementText(harness.getByTestId(`exercise-status-${i}`).props.children)).toBe(
          "Not Started"
        );
      }

      const progressionPreviews = findElements(
        tree,
        (el) => el.type === ProgressionTargetPreview
      );
      expect(progressionPreviews).toHaveLength(6);
      expect(progressionPreviews.map((el) => el.props.exerciseName)).toEqual([
        "Bench Press",
        "Incline Dumbbell Press",
        "Cable Fly",
        "Shoulder Press",
        "Lateral Raise",
        "Triceps Pushdown",
      ]);

      // Verify single RestTimerCard instance
      const restTimers = findElements(
        tree,
        (el) => typeof el.type === "function" && el.type.name === "RestTimerCard"
      );
      expect(restTimers).toHaveLength(1);
    });

    it("prompts Leave workout confirmation when tapping Go back on an active workout without completing or discarding it", () => {
      mockSessionData = buildSixExerciseSession();
      const harness = createSessionPageHarness();
      harness.render();

      harness.getButtonByAriaLabel("Go back").props.onClick?.();
      harness.render();

      const leaveDialog = harness.getByTestId("leave-workout-dialog");
      expect(leaveDialog).toBeDefined();
      expect(getElementText(leaveDialog.props.children)).toContain("Leave active workout?");
      expect(capturedCompleteMutate).not.toHaveBeenCalled();

      // Stay in workout dismisses the dialog without navigating away
      harness.getByTestId("stay-in-workout-button").props.onClick?.();
      harness.render();
      expect(harness.getByTestId("leave-workout-dialog")).toBeUndefined();
      expect(mockNavigate).not.toHaveBeenCalled();

      // Confirming Leave workout navigates away without completing the session
      harness.getButtonByAriaLabel("Go back").props.onClick?.();
      harness.render();
      harness.getByTestId("leave-workout-confirm").props.onClick?.();
      expect(capturedCompleteMutate).not.toHaveBeenCalled();
      expect(mockNavigate).toHaveBeenCalledWith("/workouts");
    });

    it("supports out-of-order execution (1 -> 4 -> return to 1 -> 3), preserves executionOrder, keeps planned array order, and never auto-advances", () => {
      jest.useFakeTimers();
      const scrollSpy = jest.fn();
      (globalThis as { document?: unknown }).document = {
        documentElement: { style: { scrollPaddingTop: "", scrollPaddingBottom: "" } },
        getElementById: jest.fn(() => ({ scrollIntoView: scrollSpy })),
      };

      try {
        mockSessionData = buildSixExerciseSession();
        const harness = createSessionPageHarness();
        harness.render();

        // Tapping overview navigation only scrolls — must NOT save or assign executionOrder
        harness.getByTestId("overview-nav-3").props.onClick?.();
        harness.render();
        expect(scrollSpy).toHaveBeenCalledTimes(1);
        expect(capturedUpdateMutate).not.toHaveBeenCalled();
        expect(getElementText(harness.getByTestId("exercise-order-3").props.children)).toBe("Planned #4");

        // 1. Start Exercise 1 (index 0) and complete both sets -> Performed #1, Completed, NO auto-advance
        harness.getRepsInput(1, 0).props.onChange?.({ target: { value: "8" } });
        harness.getCompleteButton(1, 0).props.onClick?.();
        jest.advanceTimersByTime(15_000);
        harness.render();
        expect(getElementText(harness.getByTestId("exercise-order-0").props.children)).toBe(
          "Planned #1 · Performed #1"
        );
        expect(getElementText(harness.getByTestId("exercise-status-0").props.children)).toBe(
          "In Progress"
        );

        harness.getCompleteButton(2, 0).props.onClick?.();
        jest.advanceTimersByTime(5_000);
        harness.render();
        expect(getElementText(harness.getByTestId("exercise-status-0").props.children)).toBe(
          "Completed"
        );
        expect(getElementText(harness.getByTestId("exercise-order-1").props.children)).toBe(
          "Planned #2"
        );
        // No automatic scrolling or wizard switching occurred
        expect(scrollSpy).toHaveBeenCalledTimes(1);

        // 2. Start Exercise 4 (index 3, Shoulder Press) before 2 or 3 -> Performed #2
        harness.getRepsInput(1, 3).props.onChange?.({ target: { value: "10" } });
        harness.getCompleteButton(1, 3).props.onClick?.();
        harness.render();
        expect(getElementText(harness.getByTestId("exercise-order-3").props.children)).toBe(
          "Planned #4 · Performed #2"
        );
        expect(getElementText(harness.getByTestId("exercise-status-3").props.children)).toBe(
          "In Progress"
        );

        // 3. Return to Exercise 1 and verify values & executionOrder #1 remain unchanged
        harness.getCompleteButton(2, 0).props.onClick?.(); // toggle back to incomplete
        harness.render();
        expect(harness.getRepsInput(1, 0).props.value).toBe("8");
        expect(getElementText(harness.getByTestId("exercise-order-0").props.children)).toBe(
          "Planned #1 · Performed #1"
        );
        expect(getElementText(harness.getByTestId("exercise-status-0").props.children)).toBe(
          "In Progress"
        );

        // 4. Continue with Exercise 3 (index 2, Cable Fly) -> Performed #3
        harness.getWeightInput(1, 2).props.onChange?.({ target: { value: "15" } });
        harness.render();
        expect(getElementText(harness.getByTestId("exercise-order-2").props.children)).toBe(
          "Planned #3 · Performed #3"
        );

        // Save and verify planned order is preserved alongside executionOrder metadata
        harness.getButtonByText("Save").props.onClick?.();
        const saved = capturedUpdateMutate.mock.calls[capturedUpdateMutate.mock.calls.length - 1][0] as WorkoutSession;
        expect(saved.exercises.map((ex) => ex.exerciseName)).toEqual([
          "Bench Press",
          "Incline Dumbbell Press",
          "Cable Fly",
          "Shoulder Press",
          "Lateral Raise",
          "Triceps Pushdown",
        ]);
        expect(saved.exercises.map((ex) => ex.executionOrder)).toEqual([
          1,
          undefined,
          3,
          2,
          undefined,
          undefined,
        ]);
        expect(saved.exercises[0].sets[0].reps).toBe(8);
        expect(saved.exercises[3].sets[0].reps).toBe(10);
        expect(saved.exercises[2].sets[0].weight).toBe(15);
      } finally {
        jest.useRealTimers();
      }
    });

    it("isolates reps, RIR, Clear, and saving indicators strictly per exercise and set", () => {
      mockSessionData = buildSixExerciseSession();
      autoResolveUpdate = false;
      const harness = createSessionPageHarness();
      harness.render();

      // Edit reps on Ex 1 (index 0) and Ex 2 (index 1) independently
      harness.getRepsInput(1, 0).props.onChange?.({ target: { value: "7" } });
      harness.getRepsInput(1, 1).props.onChange?.({ target: { value: "13" } });
      harness.render();
      expect(harness.getRepsInput(1, 0).props.value).toBe("7");
      expect(harness.getRepsInput(1, 1).props.value).toBe("13");

      // Expand and set RIR on Ex 3 (index 2) without affecting Ex 4 (index 3)
      harness.getRirToggle(1, 2).props.onClick?.();
      harness.getRirToggle(1, 3).props.onClick?.();
      harness.render();
      harness.getRirInput(1, 2).props.onChange?.({ target: { value: "2" } });
      harness.render();
      expect(harness.getRirInput(1, 2).props.value).toBe("2");
      expect(harness.getRirInput(1, 3).props.value).toBe("");

      // Clear on Ex 6 (last exercise, index 5) Set 1 does NOT clear Ex 1 Set 1
      harness.getClearRepsButton(1, 5).props.onClick?.();
      harness.render();
      expect(harness.getRepsInput(1, 5).props.value).toBe("");
      expect(harness.getRepsInput(1, 0).props.value).toBe("7");
      // Enter valid reps so completing Ex 4 can proceed
      harness.getRepsInput(1, 5).props.onChange?.({ target: { value: "12" } });
      harness.render();

      // Verify saving spinner indicator is keyed by exerciseIndex:setIdx (not setIdx alone)
      harness.getCompleteButton(1, 3).props.onClick?.();
      mockUpdatePending = true;
      harness.render();

      const ex4BtnClass = String(harness.getCompleteButton(1, 3).props.className);
      const ex1BtnClass = String(harness.getCompleteButton(1, 0).props.className);
      expect(ex4BtnClass).toContain("cursor-not-allowed");
      expect(ex1BtnClass).not.toContain("cursor-not-allowed");

      lastSettledCallback?.();
      mockUpdatePending = false;
      harness.render();
    });

    it("allows finishing with skipped exercises when all drafts are valid, without marking skipped exercises complete", async () => {
      mockSessionData = buildSixExerciseSession();
      const harness = createSessionPageHarness();
      harness.render();

      harness.getCompleteButton(1, 0).props.onClick?.();
      harness.render();

      await harness.getButtonByText("Finish Workout").props.onClick?.();
      expect(capturedCompleteMutate).toHaveBeenCalledTimes(1);

      const lastSaved = capturedUpdateMutate.mock.calls[0][0] as WorkoutSession;
      expect(lastSaved.exercises[0].sets[0].completed).toBe(true);
      expect(lastSaved.exercises[1].sets).toEqual([]);
      expect(lastSaved.exercises[1].executionOrder).toBeUndefined();
    });

    it("blocks finishing workout when an invalid empty reps draft exists in any exercise card", async () => {
      mockSessionData = buildSixExerciseSession();
      const harness = createSessionPageHarness();
      harness.render();

      harness.getClearRepsButton(1, 5).props.onClick?.();
      harness.render();

      await harness.getButtonByText("Finish Workout").props.onClick?.();
      expect(capturedCompleteMutate).not.toHaveBeenCalled();
      expect(toast.error).toHaveBeenCalled();
    });

    it("supports Clear reps 18 -> Clear -> 8 and 15 -> Clear -> 12 on first, last, and out-of-order exercises", () => {
      mockSessionData = buildSixExerciseSession();
      const harness = createSessionPageHarness();
      harness.render();

      // First exercise (index 0): 18 -> Clear -> 8
      harness.getClearRepsButton(1, 0).props.onClick?.();
      harness.render();
      expect(harness.getRepsInput(1, 0).props.value).toBe("");
      harness.getRepsInput(1, 0).props.onChange?.({ target: { value: "8" } });

      // Out-of-order exercise (index 3, Shoulder Press): 12 -> Clear -> 10
      harness.getClearRepsButton(1, 3).props.onClick?.();
      harness.render();
      expect(harness.getRepsInput(1, 3).props.value).toBe("");
      harness.getRepsInput(1, 3).props.onChange?.({ target: { value: "10" } });

      // Last exercise (index 5, Triceps Pushdown): 15 -> Clear -> 12
      harness.getClearRepsButton(1, 5).props.onClick?.();
      harness.render();
      expect(harness.getRepsInput(1, 5).props.value).toBe("");
      harness.getRepsInput(1, 5).props.onChange?.({ target: { value: "12" } });
      harness.render();

      harness.getButtonByText("Save").props.onClick?.();
      const saved = capturedUpdateMutate.mock.calls[0][0] as WorkoutSession;
      expect(saved.exercises[0].sets[0].reps).toBe(8);
      expect(saved.exercises[3].sets[0].reps).toBe(10);
      expect(saved.exercises[5].sets[0].reps).toBe(12);
    });
  });

  describe("Issue 1 — Controlled Reps Draft Lifecycle", () => {
    it("renders text input with numeric inputMode and selects existing value on focus", () => {
      const harness = createSessionPageHarness();
      harness.render();

      const repsInput = harness.getRepsInput(1);
      expect(repsInput.props.type).toBe("text");
      expect(repsInput.props.inputMode).toBe("numeric");
      expect(repsInput.props.pattern).toBe("[0-9]*");
      expect(repsInput.props.value).toBe("15");

      const selectSpy = jest.fn();
      repsInput.props.onFocus?.({ currentTarget: { select: selectSpy } });
      expect(selectSpy).toHaveBeenCalledTimes(1);
    });

    it("replaces 15 with 8 and replaces 15 with 1 without clamping to 1 prematurely", () => {
      const harness = createSessionPageHarness();
      harness.render();

      harness.getRepsInput(1).props.onChange?.({ target: { value: "" } });
      harness.render();
      expect(harness.getRepsInput(1).props.value).toBe("");

      harness.getRepsInput(1).props.onChange?.({ target: { value: "8" } });
      harness.render();
      expect(harness.getRepsInput(1).props.value).toBe("8");

      harness.getRepsInput(2).props.onChange?.({ target: { value: "" } });
      harness.render();
      expect(harness.getRepsInput(2).props.value).toBe("");
      harness.getRepsInput(2).props.onChange?.({ target: { value: "1" } });
      harness.render();
      expect(harness.getRepsInput(2).props.value).toBe("1");

      harness.getButtonByText("Save").props.onClick?.();
      expect(capturedUpdateMutate).toHaveBeenCalledTimes(1);
      const saved = capturedUpdateMutate.mock.calls[0][0] as WorkoutSession;
      expect(saved.exercises[0].sets[0].reps).toBe(8);
      expect(saved.exercises[0].sets[1].reps).toBe(1);
    });

    it("supports direct single-digit 9 and multi-digit 12 and 108 entries", () => {
      const harness = createSessionPageHarness();
      harness.render();

      harness.getRepsInput(1).props.onChange?.({ target: { value: "9" } });
      harness.getRepsInput(2).props.onChange?.({ target: { value: "12" } });
      harness.getRepsInput(3).props.onChange?.({ target: { value: "108" } });
      harness.render();

      expect(harness.getRepsInput(1).props.value).toBe("9");
      expect(harness.getRepsInput(2).props.value).toBe("12");
      expect(harness.getRepsInput(3).props.value).toBe("108");

      harness.getButtonByText("Save").props.onClick?.();
      const saved = capturedUpdateMutate.mock.calls[0][0] as WorkoutSession;
      expect(saved.exercises[0].sets.map((s) => s.reps)).toEqual([9, 12, 108]);
    });

    it("allows clearing temporarily and entering a single digit after blur/re-focus", () => {
      const harness = createSessionPageHarness();
      harness.render();

      harness.getRepsInput(1).props.onChange?.({ target: { value: "" } });
      harness.render();
      expect(harness.getRepsInput(1).props.value).toBe("");

      harness.getRepsInput(1).props.onBlur?.();
      harness.render();
      expect(harness.getRepsInput(1).props.value).toBe("");

      harness.getRepsInput(1).props.onChange?.({ target: { value: "5" } });
      harness.getRepsInput(1).props.onBlur?.();
      harness.render();
      expect(harness.getRepsInput(1).props.value).toBe("5");
    });

    it("rejects negative, decimal, and non-numeric inputs", () => {
      const harness = createSessionPageHarness();
      harness.render();

      harness.getRepsInput(1).props.onChange?.({ target: { value: "-4" } });
      harness.getRepsInput(1).props.onChange?.({ target: { value: "8.5" } });
      harness.getRepsInput(1).props.onChange?.({ target: { value: "abc" } });
      harness.getRepsInput(1).props.onChange?.({ target: { value: "12a" } });
      harness.render();

      expect(harness.getRepsInput(1).props.value).toBe("15");
    });

    it("prevents blank or zero reps from being marked complete, saved, or finished", async () => {
      const harness = createSessionPageHarness();
      harness.render();

      harness.getRepsInput(1).props.onChange?.({ target: { value: "" } });
      harness.render();
      expect(harness.getRepsInput(1).props["aria-invalid"]).toBe(true);

      harness.getCompleteButton(1).props.onClick?.();
      expect(capturedUpdateMutate).not.toHaveBeenCalled();
      expect(toast.error).toHaveBeenCalled();

      harness.getButtonByText("Save").props.onClick?.();
      expect(capturedUpdateMutate).not.toHaveBeenCalled();

      await harness.getButtonByText("Finish Workout").props.onClick?.();
      expect(capturedCompleteMutate).not.toHaveBeenCalled();

      jest.clearAllMocks();
      harness.getRepsInput(1).props.onChange?.({ target: { value: "0" } });
      harness.render();
      expect(harness.getRepsInput(1).props["aria-invalid"]).toBe(true);
      harness.getCompleteButton(1).props.onClick?.();
      expect(capturedUpdateMutate).not.toHaveBeenCalled();
    });

    it("provides per-set accessible Clear reps controls, prevents pointer blur, and disables completed sets", () => {
      mockSessionData = buildSessionFixture({
        exercises: [
          {
            exerciseName: "Incline Dumbbell Curl",
            plannedSets: 2,
            plannedReps: 18,
            plannedWeight: 20.5,
            sets: [
              { setNumber: 1, weight: 20.5, reps: 18, completed: false },
              { setNumber: 2, weight: 20.5, reps: 15, completed: true },
            ],
          },
        ],
      });

      const harness = createSessionPageHarness();
      harness.render();

      const clearBtn1 = harness.getClearRepsButton(1);
      const clearBtn2 = harness.getClearRepsButton(2);

      expect(clearBtn1).toBeDefined();
      expect(clearBtn1.props.disabled).toBe(false);
      expect(getElementText(clearBtn1.props.children)).toContain("Clear set 1");

      expect(clearBtn2).toBeDefined();
      expect(clearBtn2.props.disabled).toBe(true);
      expect(getElementText(clearBtn2.props.children)).toContain("Clear set 2");

      const pointerPreventDefault = jest.fn();
      const mousePreventDefault = jest.fn();
      clearBtn1.props.onPointerDown?.({ preventDefault: pointerPreventDefault });
      clearBtn1.props.onMouseDown?.({ preventDefault: mousePreventDefault });
      expect(pointerPreventDefault).toHaveBeenCalledTimes(1);
      expect(mousePreventDefault).toHaveBeenCalledTimes(1);
    });

    it("Scenario A & B: tapping Clear empties 18 and 15 so entering 8 and 12 produces exact values", () => {
      mockSessionData = buildSessionFixture({
        exercises: [
          {
            exerciseName: "Incline Dumbbell Curl",
            plannedSets: 2,
            plannedReps: 18,
            plannedWeight: 20.5,
            sets: [
              { setNumber: 1, weight: 20.5, reps: 18, completed: false },
              { setNumber: 2, weight: 20.5, reps: 15, completed: false },
            ],
          },
        ],
      });

      const harness = createSessionPageHarness();
      harness.render();

      harness.getClearRepsButton(1).props.onClick?.();
      harness.render();
      expect(harness.getRepsInput(1).props.value).toBe("");
      harness.getRepsInput(1).props.onChange?.({ target: { value: "8" } });
      harness.render();
      expect(harness.getRepsInput(1).props.value).toBe("8");

      harness.getClearRepsButton(2).props.onClick?.();
      harness.render();
      expect(harness.getRepsInput(2).props.value).toBe("");
      harness.getRepsInput(2).props.onChange?.({ target: { value: "12" } });
      harness.render();
      expect(harness.getRepsInput(2).props.value).toBe("12");

      harness.getButtonByText("Save").props.onClick?.();
      expect(capturedUpdateMutate).toHaveBeenCalledTimes(1);
      const saved = capturedUpdateMutate.mock.calls[0][0] as WorkoutSession;
      expect(saved.exercises[0].sets[0].reps).toBe(8);
      expect(saved.exercises[0].sets[1].reps).toBe(12);
    });

    it("Scenario C: Clear leaves reps invalid until a valid whole number is entered", () => {
      const harness = createSessionPageHarness();
      harness.render();

      harness.getClearRepsButton(1).props.onClick?.();
      harness.render();
      expect(harness.getRepsInput(1).props.value).toBe("");
      expect(harness.getRepsInput(1).props["aria-invalid"]).toBe(true);

      harness.getButtonByText("Save").props.onClick?.();
      harness.getCompleteButton(1).props.onClick?.();
      expect(capturedUpdateMutate).not.toHaveBeenCalled();
      expect(toast.error).toHaveBeenCalled();

      harness.getRepsInput(1).props.onChange?.({ target: { value: "9" } });
      harness.render();
      expect(harness.getRepsInput(1).props["aria-invalid"]).toBeUndefined();

      harness.getButtonByText("Save").props.onClick?.();
      expect(capturedUpdateMutate).toHaveBeenCalledTimes(1);
      const saved = capturedUpdateMutate.mock.calls[0][0] as WorkoutSession;
      expect(saved.exercises[0].sets[0].reps).toBe(9);
    });

    it("uses the latest valid edited value on Save, Set Completion, and Finish Workout", async () => {
      const harness = createSessionPageHarness();
      harness.render();

      harness.getRepsInput(1).props.onChange?.({ target: { value: "8" } });
      harness.getCompleteButton(1).props.onClick?.();
      harness.render();

      expect(capturedUpdateMutate).toHaveBeenCalledTimes(1);
      const completedPayload = capturedUpdateMutate.mock.calls[0][0] as WorkoutSession;
      expect(completedPayload.exercises[0].sets[0]).toEqual({
        setNumber: 1,
        weight: 20.5,
        reps: 8,
        completed: true,
      });
      expect(completedPayload.exercises[0].executionOrder).toBe(1);

      harness.getRepsInput(2).props.onChange?.({ target: { value: "6" } });
      harness.render();

      await harness.getButtonByText("Finish Workout").props.onClick?.();
      expect(capturedUpdateMutateAsync).toHaveBeenCalledTimes(1);
      const persistedBeforeComplete = capturedUpdateMutateAsync.mock.calls[0][0] as WorkoutSession;
      expect(persistedBeforeComplete.exercises[0].sets[1].reps).toBe(6);
      expect(capturedCompleteMutate).toHaveBeenCalledTimes(1);
    });

    it("preserves valid edits across multiple exercise cards without leaking drafts", () => {
      const harness = createSessionPageHarness();
      harness.render();

      harness.getRepsInput(1, 0).props.onChange?.({ target: { value: "7" } });
      harness.render();
      expect(harness.getRepsInput(1, 1).props.value).toBe("10");

      harness.getRepsInput(1, 1).props.onChange?.({ target: { value: "14" } });
      harness.render();
      expect(harness.getRepsInput(1, 0).props.value).toBe("7");
      expect(harness.getRepsInput(1, 1).props.value).toBe("14");
    });
  });

  describe("Issue 2 — Per-Set Historical Performance Rendering", () => {
    it("displays corresponding historical set weight and reps for Set 1, Set 2, and Set 3 instead of aggregate", () => {
      const harness = createSessionPageHarness();
      const tree = harness.render();

      expect(getElementText(harness.getPreviousCell(1, 0).props.children)).toBe("20.5 × 15");
      expect(getElementText(harness.getPreviousCell(2, 0).props.children)).toBe("20.5 × 12");
      expect(getElementText(harness.getPreviousCell(3, 0).props.children)).toBe("20.5 × 9");

      const allPreviousText = findElements(
        tree,
        (el) =>
          typeof el.props["data-testid"] === "string" &&
          el.props["data-testid"].startsWith("previous-set-0-")
      ).map((el) => getElementText(el.props.children));

      expect(allPreviousText.some((txt) => txt.includes("36"))).toBe(false);
    });

    it("displays an em dash when no matching historical set exists (including added sets or skipped historical sets)", () => {
      mockSessionData = buildSessionFixture({
        exercises: [
          {
            exerciseName: "Incline Dumbbell Curl",
            plannedSets: 3,
            plannedReps: 12,
            plannedWeight: 20.5,
            progressionInsight: {
              reason: "Maintain 20.5 kg",
              previousWeight: 20.5,
              previousReps: 24,
              previousTotalReps: 24,
              previousSets: [
                { setNumber: 1, weight: 20.5, reps: 15 },
                { setNumber: 3, weight: 20.5, reps: 9 },
              ],
            },
            sets: [],
          },
        ],
      });

      const harness = createSessionPageHarness();
      harness.render();

      expect(getElementText(harness.getPreviousCell(1, 0).props.children)).toBe("20.5 × 15");
      expect(getElementText(harness.getPreviousCell(2, 0).props.children)).toBe("—");
      expect(getElementText(harness.getPreviousCell(3, 0).props.children)).toBe("20.5 × 9");

      harness.getAddSetButton(0).props.onClick?.();
      harness.render();
      expect(getElementText(harness.getPreviousCell(4, 0).props.children)).toBe("—");
    });

    it("displays bodyweight sets using BW prefix", () => {
      const harness = createSessionPageHarness();
      harness.render();

      expect(getElementText(harness.getPreviousCell(1, 1).props.children)).toBe("BW × 12");
      expect(getElementText(harness.getPreviousCell(2, 1).props.children)).toBe("BW × 10");
      expect(getElementText(harness.getPreviousCell(3, 1).props.children)).toBe("BW × 8");
    });

    it("does not repeat aggregate previousReps in every row for older sessions without previousSets", () => {
      mockSessionData = buildSessionFixture({
        exercises: [
          {
            exerciseName: "Incline Dumbbell Curl",
            plannedSets: 3,
            plannedReps: 15,
            plannedWeight: 20.5,
            progressionInsight: {
              reason: "Maintain 20.5 kg",
              previousWeight: 20.5,
              previousReps: 45,
            },
            sets: [],
          },
        ],
      });

      const harness = createSessionPageHarness();
      const tree = harness.render();

      expect(getElementText(harness.getPreviousCell(1, 0).props.children)).toBe("—");
      expect(getElementText(harness.getPreviousCell(2, 0).props.children)).toBe("—");
      expect(getElementText(harness.getPreviousCell(3, 0).props.children)).toBe("—");

      const legacySummary = findElements(
        tree,
        (el) => el.props["data-testid"] === "legacy-previous-summary"
      )[0];
      expect(legacySummary).toBeDefined();
      expect(getElementText(legacySummary.props.children)).toBe(
        "Last session total: 20.5 kg × 45 total reps"
      );
    });
  });

  describe("Workout Intelligence — Anomaly Detection, Rapid Logging & Optional RIR", () => {
    it("allows completing sets normally without warnings across ordinary (>10s) intervals and small progression", () => {
      let fakeNow = 1_000_000;
      const nowSpy = jest.spyOn(Date, "now").mockImplementation(() => fakeNow);
      try {
        const harness = createSessionPageHarness();
        harness.render();

        harness.getWeightInput(1, 0).props.onChange?.({ target: { value: "22.5" } });
        harness.getCompleteButton(1, 0).props.onClick?.();
        harness.render();

        expect(harness.getDialog()).toBeUndefined();
        expect(capturedUpdateMutate).toHaveBeenCalledTimes(1);

        fakeNow += 15_000;
        harness.getCompleteButton(2, 0).props.onClick?.();
        harness.render();

        expect(harness.getDialog()).toBeUndefined();
        expect(capturedUpdateMutate).toHaveBeenCalledTimes(2);
      } finally {
        nowSpy.mockRestore();
      }
    });

    it("detects rapid consecutive completions within the same exercise, names the exercise/set, and does not falsely warn when switching exercises", () => {
      let fakeNow = 2_000_000;
      const nowSpy = jest.spyOn(Date, "now").mockImplementation(() => fakeNow);
      try {
        const harness = createSessionPageHarness();
        harness.render();

        harness.getCompleteButton(1, 0).props.onClick?.();
        harness.render();
        expect(capturedUpdateMutate).toHaveBeenCalledTimes(1);

        fakeNow += 2_000;
        harness.getCompleteButton(2, 0).props.onClick?.();
        harness.render();

        const dialog = harness.getDialog();
        expect(dialog).toBeDefined();
        const dialogText = getElementText(dialog.props.children);
        expect(dialogText).toContain("Incline Dumbbell Curl — Set 2");
        expect(dialogText).toContain("very quickly after the previous set");
        expect(capturedUpdateMutate).toHaveBeenCalledTimes(1);

        harness.getCompleteButton(2, 0).props.onClick?.();
        expect(capturedUpdateMutate).toHaveBeenCalledTimes(1);

        harness.getButtonByText("Return to editing").props.onClick?.();
        harness.render();
        expect(harness.getDialog()).toBeUndefined();
        expect(capturedUpdateMutate).toHaveBeenCalledTimes(1);

        fakeNow += 1_000;
        harness.getCompleteButton(2, 0).props.onClick?.();
        harness.render();
        harness.getButtonByText("Confirm completion").props.onClick?.();
        harness.render();
        expect(harness.getDialog()).toBeUndefined();
        expect(capturedUpdateMutate).toHaveBeenCalledTimes(2);

        // Completing Exercise 2 immediately (1s later) must NOT trigger a false rapid warning
        fakeNow += 1_000;
        harness.getCompleteButton(1, 1).props.onClick?.();
        harness.render();
        expect(harness.getDialog()).toBeUndefined();
        expect(capturedUpdateMutate).toHaveBeenCalledTimes(3);
      } finally {
        nowSpy.mockRestore();
      }
    });

    it("warns once for large weight/reps/set-count anomalies, names the exercise, respects Edit set, and remembers confirmation", () => {
      let fakeNow = 3_000_000;
      const nowSpy = jest.spyOn(Date, "now").mockImplementation(() => fakeNow);
      try {
        const harness = createSessionPageHarness();
        harness.render();

        harness.getWeightInput(1, 0).props.onChange?.({ target: { value: "50" } });
        harness.getRepsInput(1, 0).props.onChange?.({ target: { value: "25" } });
        harness.getCompleteButton(1, 0).props.onClick?.();
        harness.render();

        const dialog = harness.getDialog();
        expect(dialog).toBeDefined();
        const dialogText = getElementText(dialog.props.children);
        expect(dialogText).toContain("Unusual performance detected");
        expect(dialogText).toContain("Incline Dumbbell Curl — Set 1");
        expect(dialogText).toContain("Weight jumped from 20.5 kg to 50 kg");
        expect(dialogText).toContain("Reps jumped from 15 to 25");
        expect(capturedUpdateMutate).not.toHaveBeenCalled();

        harness.getButtonByText("Edit set").props.onClick?.();
        harness.render();
        expect(harness.getDialog()).toBeUndefined();
        expect(harness.getWeightInput(1, 0).props.value).toBe(50);
        expect(harness.getRepsInput(1, 0).props.value).toBe("25");
        expect(capturedUpdateMutate).not.toHaveBeenCalled();

        harness.getCompleteButton(1, 0).props.onClick?.();
        harness.render();
        harness.getButtonByText("Yes, I completed this set").props.onClick?.();
        harness.render();

        expect(capturedUpdateMutate).toHaveBeenCalledTimes(1);
        const saved = capturedUpdateMutate.mock.calls[0][0] as WorkoutSession;
        expect(saved.exercises[0].sets[0]).toMatchObject({
          setNumber: 1,
          weight: 50,
          reps: 25,
          completed: true,
        });

        fakeNow += 20_000;
        harness.getCompleteButton(1, 0).props.onClick?.();
        harness.render();
        harness.getCompleteButton(1, 0).props.onClick?.();
        harness.render();
        expect(harness.getDialog()).toBeUndefined();
        expect(capturedUpdateMutate).toHaveBeenCalledTimes(3);

        fakeNow += 20_000;
        harness.getAddSetButton(0).props.onClick?.();
        harness.getAddSetButton(0).props.onClick?.();
        harness.render();
        harness.getCompleteButton(5, 0).props.onClick?.();
        harness.render();

        const spikeDialog = harness.getDialog();
        expect(spikeDialog).toBeDefined();
        expect(getElementText(spikeDialog.props.children)).toContain("exceeds your typical 3-set baseline");
      } finally {
        nowSpy.mockRestore();
      }
    });

    it("does not flag bodyweight exercises on weight or warn for warmups/missing history", () => {
      mockSessionData = buildSessionFixture({
        exercises: [
          {
            exerciseName: "Bodyweight Pull Up",
            plannedSets: 3,
            plannedReps: 10,
            plannedWeight: 0,
            progressionInsight: {
              reason: "Maintain bodyweight reps",
              previousSets: [{ setNumber: 1, weight: 0, reps: 10 }],
            },
            sets: [],
          },
          {
            exerciseName: "Barbell Squat",
            plannedSets: 3,
            plannedReps: 5,
            plannedWeight: 100,
            progressionInsight: {
              reason: "Maintain 100 kg",
              previousSets: [
                { setNumber: 1, weight: 40, reps: 8 },
                { setNumber: 2, weight: 100, reps: 5 },
              ],
            },
            sets: [],
          },
        ],
      });

      const harness = createSessionPageHarness();
      harness.render();

      harness.getWeightInput(1, 0).props.onChange?.({ target: { value: "10" } });
      harness.getCompleteButton(1, 0).props.onClick?.();
      harness.render();
      expect(harness.getDialog()).toBeUndefined();

      harness.getWeightInput(1, 1).props.onChange?.({ target: { value: "60" } });
      harness.getCompleteButton(1, 1).props.onClick?.();
      harness.render();
      expect(harness.getDialog()).toBeUndefined();
    });

    it("supports optional per-set RIR (0, 1, 2, 10), displays historical RIR, and rejects out-of-range RIR", () => {
      mockSessionData = buildSessionFixture({
        exercises: [
          {
            exerciseName: "Incline Dumbbell Curl",
            plannedSets: 4,
            plannedReps: 12,
            plannedWeight: 20.5,
            progressionInsight: {
              reason: "Maintain 20.5 kg",
              previousSets: [
                { setNumber: 1, weight: 20.5, reps: 15, rir: 2 },
                { setNumber: 2, weight: 20.5, reps: 12 },
              ],
            },
            sets: [],
          },
        ],
      });

      const harness = createSessionPageHarness();
      const initialTree = harness.render();

      const prevRir1 = findElements(
        initialTree,
        (el) => el.props["data-testid"] === "previous-rir-0-1"
      )[0];
      expect(prevRir1).toBeDefined();
      expect(getElementText(prevRir1.props.children)).toBe("Prev RIR 2");
      expect(getElementText(harness.getPreviousCell(1, 0).props.children)).toBe("20.5 × 15");

      harness.getRirToggle(1, 0).props.onClick?.();
      harness.getRirToggle(2, 0).props.onClick?.();
      harness.getRirToggle(3, 0).props.onClick?.();
      harness.getRirToggle(4, 0).props.onClick?.();
      harness.render();

      harness.getRirInput(1, 0).props.onChange?.({ target: { value: "0" } });
      harness.getRirInput(2, 0).props.onChange?.({ target: { value: "1" } });
      harness.getRirInput(3, 0).props.onChange?.({ target: { value: "2" } });
      harness.getRirInput(4, 0).props.onChange?.({ target: { value: "10" } });
      harness.render();

      harness.getButtonByText("Save").props.onClick?.();
      expect(capturedUpdateMutate).toHaveBeenCalledTimes(1);
      const saved = capturedUpdateMutate.mock.calls[0][0] as WorkoutSession;
      expect(saved.exercises[0].sets.map((s) => s.rir)).toEqual([0, 1, 2, 10]);

      jest.clearAllMocks();
      harness.getRirInput(1, 0).props.onChange?.({ target: { value: "-1" } });
      harness.getRirInput(1, 0).props.onChange?.({ target: { value: "2.5" } });
      harness.render();
      expect(harness.getRirInput(1, 0).props.value).toBe("0");

      harness.getRirInput(1, 0).props.onChange?.({ target: { value: "11" } });
      harness.render();
      expect(harness.getRirInput(1, 0).props["aria-invalid"]).toBe(true);

      harness.getCompleteButton(1, 0).props.onClick?.();
      harness.getButtonByText("Save").props.onClick?.();
      expect(capturedUpdateMutate).not.toHaveBeenCalled();
      expect(toast.error).toHaveBeenCalled();

      harness.getRirInput(1, 0).props.onChange?.({ target: { value: "" } });
      harness.render();
      harness.getButtonByText("Save").props.onClick?.();
      expect(capturedUpdateMutate).toHaveBeenCalledTimes(1);
      const savedCleared = capturedUpdateMutate.mock.calls[0][0] as WorkoutSession;
      expect("rir" in savedCleared.exercises[0].sets[0]).toBe(false);
    });

    it("renders container-responsive set cards without truncating long exercise names or previous performance", () => {
      mockSessionData = buildSessionFixture({
        exercises: [
          {
            exerciseName: "Incline Dumbbell Curl & Supinated Forearm Specialization",
            plannedSets: 1,
            plannedReps: 12,
            plannedWeight: 22.5,
            progressionInsight: {
              reason: "Maintain weight until all sets hit 12 reps",
              previousSets: [{ setNumber: 1, weight: 22.5, reps: 11, rir: 1 }],
            },
            sets: [{ setNumber: 1, weight: 22.5, reps: 18, completed: false }],
          },
        ],
      });

      const harness = createSessionPageHarness();
      const tree = harness.render();

      const containerEl = findElements(
        tree,
        (el) => typeof el.props.className === "string" && el.props.className.includes("@container")
      )[0];
      expect(containerEl).toBeDefined();

      const titleEl = findElements(tree, (el) => el.type === "h2")[0];
      expect(titleEl).toBeDefined();
      expect(String(titleEl.props.className)).toContain("break-words");
      expect(String(titleEl.props.className)).not.toContain("truncate");

      const prevCell = harness.getPreviousCell(1, 0);
      expect(String(prevCell.props.className)).toContain("break-words");
      expect(String(prevCell.props.className)).not.toContain("truncate");

      const clearBtn = harness.getClearRepsButton(1, 0);
      expect(clearBtn.props["aria-label"]).toBe(
        "Clear reps for Incline Dumbbell Curl & Supinated Forearm Specialization set 1"
      );
    });
  });

  describe("M4.1 — Previous Session Prefill & Copy Previous Set", () => {
    it("renders Previous session bar distinct from ProgressionTargetPreview, formats bodyweight without 0 kg, and hides bar when history is missing", () => {
      mockSessionData = buildSessionFixture({
        exercises: [
          {
            exerciseName: "Bench Press",
            plannedSets: 3,
            plannedReps: 10,
            plannedWeight: 60,
            progressionInsight: {
              reason: "Increase load",
              previousSets: [
                { setNumber: 1, weight: 57.5, reps: 10, rir: 2 },
                { setNumber: 2, weight: 57.5, reps: 9 },
              ],
            },
            sets: [],
          },
          {
            exerciseName: "Pull Up",
            plannedSets: 2,
            plannedReps: 10,
            plannedWeight: 0,
            progressionInsight: {
              reason: "Add reps",
              previousSets: [
                { setNumber: 1, weight: 0, reps: 12 },
                { setNumber: 2, weight: 0, reps: 10 },
              ],
            },
            sets: [],
          },
          {
            exerciseName: "Cable Lateral Raise",
            plannedSets: 3,
            plannedReps: 15,
            plannedWeight: 5,
            sets: [],
          },
        ],
      });

      const harness = createSessionPageHarness();
      harness.render();

      // Weighted exercise shows mismatch note (2 previous vs 3 planned)
      expect(getElementText(harness.getByTestId("previous-session-summary-0").props.children)).toBe(
        "57.5 kg · 2 sets (10, 9 reps)"
      );
      expect(getElementText(harness.getByTestId("previous-session-mismatch-0").props.children)).toBe(
        "Matches 2 of 3 planned sets."
      );
      expect(harness.getByTestId("prefill-previous-0")).toBeDefined();

      // Bodyweight exercise never shows "0 kg"
      const bwSummary = getElementText(harness.getByTestId("previous-session-summary-1").props.children);
      expect(bwSummary).toBe("Bodyweight · 2 sets (12, 10 reps)");
      expect(bwSummary).not.toContain("0 kg");

      // Missing history omits the Previous session bar and Use previous button
      expect(harness.getByTestId("previous-session-bar-2")).toBeUndefined();
      expect(harness.getByTestId("prefill-previous-2")).toBeUndefined();
    });

    it("prefills editable weight and reps without completing sets, copying RIR, assigning executionOrder, or clobbering manual edits", () => {
      mockSessionData = buildSessionFixture({
        exercises: [
          {
            exerciseName: "Incline Dumbbell Press",
            plannedSets: 3,
            plannedReps: 10,
            plannedWeight: 20,
            progressionInsight: {
              reason: "Maintain",
              previousSets: [
                { setNumber: 1, weight: 25, reps: 12, rir: 2 },
                { setNumber: 2, weight: 25, reps: 10, rir: 1 },
                { setNumber: 3, weight: 22.5, reps: 11, rir: 0 },
              ],
            },
            sets: [],
          },
        ],
      });

      const harness = createSessionPageHarness();
      harness.render();

      // One-tap prefill populates editable drafts without saving, completing, or assigning executionOrder
      harness.getByTestId("prefill-previous-0").props.onClick?.();
      harness.render();

      expect(capturedUpdateMutate).not.toHaveBeenCalled();
      expect(getElementText(harness.getByTestId("exercise-order-0").props.children)).toBe("Planned #1");
      expect(getElementText(harness.getByTestId("exercise-status-0").props.children)).toBe("Not Started");
      expect(harness.getWeightInput(1, 0).props.value).toBe(25);
      expect(harness.getRepsInput(1, 0).props.value).toBe("12");
      expect(harness.getWeightInput(2, 0).props.value).toBe(25);
      expect(harness.getRepsInput(2, 0).props.value).toBe("10");
      expect(harness.getWeightInput(3, 0).props.value).toBe(22.5);
      expect(harness.getRepsInput(3, 0).props.value).toBe("11");

      // RIR was NOT copied from previous session
      harness.getRirToggle(1, 0).props.onClick?.();
      harness.render();
      expect(harness.getRirInput(1, 0).props.value).toBe("");

      // User edits Set 1 manually -> assigns executionOrder #1
      harness.getWeightInput(1, 0).props.onChange?.({ target: { value: "27.5" } });
      harness.getRepsInput(1, 0).props.onChange?.({ target: { value: "8" } });
      harness.render();
      expect(getElementText(harness.getByTestId("exercise-order-0").props.children)).toBe(
        "Planned #1 · Performed #1"
      );

      // Re-clicking Use previous must preserve manually edited Set 1
      harness.getByTestId("prefill-previous-0").props.onClick?.();
      harness.render();
      expect(harness.getWeightInput(1, 0).props.value).toBe(27.5);
      expect(harness.getRepsInput(1, 0).props.value).toBe("8");
    });

    it("copies previous set weight and effective reps (including pending draft) without copying completed/RIR or assigning executionOrder on unstarted exercises", () => {
      mockSessionData = buildSessionFixture({
        exercises: [
          {
            exerciseName: "Shoulder Press",
            plannedSets: 3,
            plannedReps: 10,
            plannedWeight: 40,
            sets: [
              { setNumber: 1, weight: 42.5, reps: 10, completed: false, rir: 2 },
              { setNumber: 2, weight: 40, reps: 10, completed: false },
              { setNumber: 3, weight: 40, reps: 10, completed: false },
            ],
          },
        ],
      });

      const harness = createSessionPageHarness();
      harness.render();

      // Copy Set 1 into Set 2 on an unstarted exercise -> copies weight/reps, preserves unstarted status & blank RIR
      expect(harness.getByTestId("copy-prev-set-0-1")).toBeUndefined();
      harness.getByTestId("copy-prev-set-0-2").props.onClick?.();
      harness.render();

      expect(harness.getWeightInput(2, 0).props.value).toBe(42.5);
      expect(harness.getRepsInput(2, 0).props.value).toBe("10");
      expect(getElementText(harness.getByTestId("exercise-order-0").props.children)).toBe("Planned #1");
      harness.getRirToggle(2, 0).props.onClick?.();
      harness.render();
      expect(harness.getRirInput(2, 0).props.value).toBe("");

      // Clear Set 1 -> trying to Copy Set 1 into Set 2 shows error and preserves Set 2
      harness.getClearRepsButton(1, 0).props.onClick?.();
      harness.render();
      harness.getByTestId("copy-prev-set-0-2").props.onClick?.();
      expect(toast.error).toHaveBeenCalled();
      expect(harness.getRepsInput(2, 0).props.value).toBe("10");
    });
  });
});
