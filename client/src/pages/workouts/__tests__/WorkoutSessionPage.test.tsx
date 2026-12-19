import React from "react";
import WorkoutSessionPage from "../WorkoutSessionPage";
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
          const resolved = { ...arg, updatedAt: "2026-12-19T12:15:00.000Z" };
          config.onSuccess?.(resolved, arg);
          opts?.onSettled?.();
        },
        mutateAsync: async (arg: WorkoutSession) => {
          capturedUpdateMutateAsync(arg);
          const resolved = { ...arg, updatedAt: "2026-12-19T12:15:00.000Z" };
          config.onSuccess?.(resolved, arg);
          return resolved;
        },
        isPending: false,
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
  type?: string;
  inputMode?: string;
  pattern?: string;
  value?: string | number;
  disabled?: boolean;
  "aria-label"?: string;
  "aria-invalid"?: boolean;
  "data-testid"?: string;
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
    getRepsInput: (setNumber: number) => {
      const tree = lastTree ?? render();
      return findElements(
        tree,
        (el) => el.type === "input" && el.props["aria-label"] === `Set ${setNumber} reps`
      )[0];
    },
    getPreviousCell: (setNumber: number) => {
      const tree = lastTree ?? render();
      return findElements(
        tree,
        (el) => el.props["data-testid"] === `previous-set-${setNumber}`
      )[0];
    },
    getCompleteButton: (setNumber: number) => {
      const tree = lastTree ?? render();
      return findElements(
        tree,
        (el) =>
          el.type === "button" &&
          typeof el.props["aria-label"] === "string" &&
          el.props["aria-label"].startsWith(`Mark set ${setNumber} as `)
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

describe("WorkoutSessionPage — Reps Editing & Per-Set Previous Performance", () => {
  const originalWindow = (globalThis as { window?: unknown }).window;
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");

  beforeEach(() => {
    jest.clearAllMocks();
    capturedUpdateMutate = jest.fn();
    capturedUpdateMutateAsync = jest.fn();
    capturedCompleteMutate = jest.fn();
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
    if (originalNavigator) {
      Object.defineProperty(globalThis, "navigator", originalNavigator);
    } else {
      delete (globalThis as { navigator?: unknown }).navigator;
    }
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

      // Clear 15 -> temporary empty draft stays "" (NOT 1)
      harness.getRepsInput(1).props.onChange?.({ target: { value: "" } });
      harness.render();
      expect(harness.getRepsInput(1).props.value).toBe("");

      // Enter 8
      harness.getRepsInput(1).props.onChange?.({ target: { value: "8" } });
      harness.render();
      expect(harness.getRepsInput(1).props.value).toBe("8");

      // Replace Set 2's 15 with 1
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

      // Blurring while blank must NOT silently revert "" to 15
      harness.getRepsInput(1).props.onBlur?.();
      harness.render();
      expect(harness.getRepsInput(1).props.value).toBe("");

      // Entering "5" afterwards commits 5 cleanly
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

      // Clear Set 1 reps to blank
      harness.getRepsInput(1).props.onChange?.({ target: { value: "" } });
      harness.render();
      expect(harness.getRepsInput(1).props["aria-invalid"]).toBe(true);

      // Cannot complete Set 1
      harness.getCompleteButton(1).props.onClick?.();
      expect(capturedUpdateMutate).not.toHaveBeenCalled();
      expect(toast.error).toHaveBeenCalled();

      // Cannot Save
      harness.getButtonByText("Save").props.onClick?.();
      expect(capturedUpdateMutate).not.toHaveBeenCalled();

      // Cannot Finish Workout
      await harness.getButtonByText("Finish Workout").props.onClick?.();
      expect(capturedCompleteMutate).not.toHaveBeenCalled();

      // Also reject "0" at commit boundary
      jest.clearAllMocks();
      harness.getRepsInput(1).props.onChange?.({ target: { value: "0" } });
      harness.render();
      expect(harness.getRepsInput(1).props["aria-invalid"]).toBe(true);
      harness.getCompleteButton(1).props.onClick?.();
      expect(capturedUpdateMutate).not.toHaveBeenCalled();
    });

    it("uses the latest valid edited value on Save, Set Completion, and Finish Workout", async () => {
      const harness = createSessionPageHarness();
      harness.render();

      // Edit Set 1 reps to 8 and mark complete directly without blur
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

      // Edit Set 2 reps to 6 and press Finish Workout directly without pressing Save first
      harness.getRepsInput(2).props.onChange?.({ target: { value: "6" } });
      harness.render();

      await harness.getButtonByText("Finish Workout").props.onClick?.();
      expect(capturedUpdateMutateAsync).toHaveBeenCalledTimes(1);
      const persistedBeforeComplete = capturedUpdateMutateAsync.mock.calls[0][0] as WorkoutSession;
      expect(persistedBeforeComplete.exercises[0].sets[1].reps).toBe(6);
      expect(capturedCompleteMutate).toHaveBeenCalledTimes(1);
    });

    it("preserves valid edits when switching exercises without leaking drafts across exercises", () => {
      const harness = createSessionPageHarness();
      harness.render();

      // Edit Set 1 on Exercise 1 to 7
      harness.getRepsInput(1).props.onChange?.({ target: { value: "7" } });
      harness.render();

      // Navigate to Exercise 2 (Pull Up, plannedReps 10)
      harness.getButtonByAriaLabel("Next exercise").props.onClick?.();
      harness.render();

      expect(capturedUpdateMutate).toHaveBeenCalledTimes(1);
      expect(harness.getRepsInput(1).props.value).toBe("10");

      // Edit Exercise 2 Set 1 to 14
      harness.getRepsInput(1).props.onChange?.({ target: { value: "14" } });
      harness.render();

      // Navigate back to Exercise 1 -> still shows 7!
      harness.getButtonByAriaLabel("Previous exercise").props.onClick?.();
      harness.render();
      expect(harness.getRepsInput(1).props.value).toBe("7");

      // Navigate forward again -> Exercise 2 still shows 14!
      harness.getButtonByAriaLabel("Next exercise").props.onClick?.();
      harness.render();
      expect(harness.getRepsInput(1).props.value).toBe("14");
    });
  });

  describe("Issue 2 — Per-Set Historical Performance Rendering", () => {
    it("displays corresponding historical set weight and reps for Set 1, Set 2, and Set 3 instead of aggregate", () => {
      const harness = createSessionPageHarness();
      const tree = harness.render();

      expect(getElementText(harness.getPreviousCell(1).props.children)).toBe("20.5 × 15");
      expect(getElementText(harness.getPreviousCell(2).props.children)).toBe("20.5 × 12");
      expect(getElementText(harness.getPreviousCell(3).props.children)).toBe("20.5 × 9");

      const allPreviousText = findElements(
        tree,
        (el) => typeof el.props["data-testid"] === "string" && el.props["data-testid"].startsWith("previous-set-")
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

      expect(getElementText(harness.getPreviousCell(1).props.children)).toBe("20.5 × 15");
      expect(getElementText(harness.getPreviousCell(2).props.children)).toBe("—");
      expect(getElementText(harness.getPreviousCell(3).props.children)).toBe("20.5 × 9");

      // Add Set 4 -> displays em dash
      harness.getButtonByText("+ Add Set").props.onClick?.();
      harness.render();
      expect(getElementText(harness.getPreviousCell(4).props.children)).toBe("—");
    });

    it("displays bodyweight sets using BW prefix", () => {
      const harness = createSessionPageHarness();
      harness.render();

      // Switch to Exercise 2 (Pull Up, weight=0)
      harness.getButtonByAriaLabel("Next exercise").props.onClick?.();
      harness.render();

      expect(getElementText(harness.getPreviousCell(1).props.children)).toBe("BW × 12");
      expect(getElementText(harness.getPreviousCell(2).props.children)).toBe("BW × 10");
      expect(getElementText(harness.getPreviousCell(3).props.children)).toBe("BW × 8");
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

      expect(getElementText(harness.getPreviousCell(1).props.children)).toBe("—");
      expect(getElementText(harness.getPreviousCell(2).props.children)).toBe("—");
      expect(getElementText(harness.getPreviousCell(3).props.children)).toBe("—");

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
});
