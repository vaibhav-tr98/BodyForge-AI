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
    getWeightInput: (setNumber: number) => {
      const tree = lastTree ?? render();
      return findElements(
        tree,
        (el) => el.type === "input" && el.props["aria-label"] === `Set ${setNumber} weight`
      )[0];
    },
    getRepsInput: (setNumber: number) => {
      const tree = lastTree ?? render();
      return findElements(
        tree,
        (el) => el.type === "input" && el.props["aria-label"] === `Set ${setNumber} reps`
      )[0];
    },
    getClearRepsButton: (setNumber: number) => {
      const tree = lastTree ?? render();
      return findElements(
        tree,
        (el) => el.type === "button" && el.props["aria-label"] === `Clear reps for set ${setNumber}`
      )[0];
    },
    getRirToggle: (setNumber: number) => {
      const tree = lastTree ?? render();
      return findElements(
        tree,
        (el) => el.type === "button" && el.props["data-testid"] === `toggle-rir-${setNumber}`
      )[0];
    },
    getRirInput: (setNumber: number) => {
      const tree = lastTree ?? render();
      return findElements(
        tree,
        (el) => el.type === "input" && el.props["aria-label"] === `Set ${setNumber} RIR`
      )[0];
    },
    getDialog: () => {
      const tree = lastTree ?? render();
      return findElements(tree, (el) => el.props.role === "dialog")[0];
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

      // Pointer and mouse interactions must preventDefault so focused reps input does not blur
      const pointerPreventDefault = jest.fn();
      const mousePreventDefault = jest.fn();
      (clearBtn1.props.onPointerDown as ((e: { preventDefault: () => void }) => void) | undefined)?.({
        preventDefault: pointerPreventDefault,
      });
      (clearBtn1.props.onMouseDown as ((e: { preventDefault: () => void }) => void) | undefined)?.({
        preventDefault: mousePreventDefault,
      });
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

      // Scenario A: 18 -> Clear -> "" -> 8
      harness.getClearRepsButton(1).props.onClick?.();
      harness.render();
      expect(harness.getRepsInput(1).props.value).toBe("");
      harness.getRepsInput(1).props.onChange?.({ target: { value: "8" } });
      harness.render();
      expect(harness.getRepsInput(1).props.value).toBe("8");

      // Scenario B: 15 -> Clear -> "" -> 12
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

      // Cannot save or complete while cleared
      harness.getButtonByText("Save").props.onClick?.();
      harness.getCompleteButton(1).props.onClick?.();
      expect(capturedUpdateMutate).not.toHaveBeenCalled();
      expect(toast.error).toHaveBeenCalled();

      // Entering valid value enables saving cleanly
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

  describe("Workout Intelligence — Anomaly Detection, Rapid Logging & Optional RIR", () => {
    it("allows completing sets normally without warnings across ordinary (>10s) intervals and small progression", () => {
      let fakeNow = 1_000_000;
      const nowSpy = jest.spyOn(Date, "now").mockImplementation(() => fakeNow);
      try {
        const harness = createSessionPageHarness();
        harness.render();

        // Set 1: small weight progression (20.5 -> 22.5, +9.8%) completes immediately
        harness.getWeightInput(1).props.onChange?.({ target: { value: "22.5" } });
        harness.getCompleteButton(1).props.onClick?.();
        harness.render();

        expect(harness.getDialog()).toBeUndefined();
        expect(capturedUpdateMutate).toHaveBeenCalledTimes(1);

        // Advance clock by 15s (ordinary rest / interval) -> Set 2 completes without warning
        fakeNow += 15_000;
        harness.getCompleteButton(2).props.onClick?.();
        harness.render();

        expect(harness.getDialog()).toBeUndefined();
        expect(capturedUpdateMutate).toHaveBeenCalledTimes(2);
      } finally {
        nowSpy.mockRestore();
      }
    });

    it("detects unusually rapid consecutive completions once, confirms cleanly, and resets timing on exercise navigation", () => {
      let fakeNow = 2_000_000;
      const nowSpy = jest.spyOn(Date, "now").mockImplementation(() => fakeNow);
      try {
        const harness = createSessionPageHarness();
        harness.render();

        harness.getCompleteButton(1).props.onClick?.();
        harness.render();
        expect(capturedUpdateMutate).toHaveBeenCalledTimes(1);

        // 2 seconds later -> triggers rapid warning dialog without calling update yet
        fakeNow += 2_000;
        harness.getCompleteButton(2).props.onClick?.();
        harness.render();

        const dialog = harness.getDialog();
        expect(dialog).toBeDefined();
        expect(getElementText(dialog.props.children)).toContain(
          "You marked this set complete very quickly after the previous set. Did you finish it?"
        );
        expect(capturedUpdateMutate).toHaveBeenCalledTimes(1);

        // Pending dialog prevents duplicate completion clicks
        harness.getCompleteButton(2).props.onClick?.();
        expect(capturedUpdateMutate).toHaveBeenCalledTimes(1);

        // Return to editing cancels completion
        harness.getButtonByText("Return to editing").props.onClick?.();
        harness.render();
        expect(harness.getDialog()).toBeUndefined();
        expect(capturedUpdateMutate).toHaveBeenCalledTimes(1);

        // Re-click within 10s -> confirm once completes Set 2
        fakeNow += 1_000;
        harness.getCompleteButton(2).props.onClick?.();
        harness.render();
        harness.getButtonByText("Confirm completion").props.onClick?.();
        harness.render();
        expect(harness.getDialog()).toBeUndefined();
        expect(capturedUpdateMutate).toHaveBeenCalledTimes(2);

        // Navigate to next exercise (Pull Up) immediately (1s later) -> timing state resets cleanly
        fakeNow += 1_000;
        harness.getButtonByAriaLabel("Next exercise").props.onClick?.();
        harness.render();
        expect(capturedUpdateMutate).toHaveBeenCalledTimes(3);

        fakeNow += 500;
        harness.getCompleteButton(1).props.onClick?.();
        harness.render();
        expect(harness.getDialog()).toBeUndefined();
        expect(capturedUpdateMutate).toHaveBeenCalledTimes(4);
      } finally {
        nowSpy.mockRestore();
      }
    });

    it("warns once for large weight/reps/set-count anomalies, respects Edit set, and remembers confirmation", () => {
      let fakeNow = 3_000_000;
      const nowSpy = jest.spyOn(Date, "now").mockImplementation(() => fakeNow);
      try {
        const harness = createSessionPageHarness();
        harness.render();

        // Set 1: weight jumps from 20.5 to 50 kg (>20%) AND reps jump from 15 to 25 (>50% & +10 reps)
        harness.getWeightInput(1).props.onChange?.({ target: { value: "50" } });
        harness.getRepsInput(1).props.onChange?.({ target: { value: "25" } });
        harness.getCompleteButton(1).props.onClick?.();
        harness.render();

        const dialog = harness.getDialog();
        expect(dialog).toBeDefined();
        const dialogText = getElementText(dialog.props.children);
        expect(dialogText).toContain("Unusual performance detected");
        expect(dialogText).toContain("Weight jumped from 20.5 kg to 50 kg");
        expect(dialogText).toContain("Reps jumped from 15 to 25");
        expect(capturedUpdateMutate).not.toHaveBeenCalled();

        // Edit set dismisses without modifying entered values or committing
        harness.getButtonByText("Edit set").props.onClick?.();
        harness.render();
        expect(harness.getDialog()).toBeUndefined();
        expect(harness.getWeightInput(1).props.value).toBe(50);
        expect(harness.getRepsInput(1).props.value).toBe("25");
        expect(capturedUpdateMutate).not.toHaveBeenCalled();

        // Confirm legitimate exceptional performance
        harness.getCompleteButton(1).props.onClick?.();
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

        // Toggling Set 1 off and back on after >10s does not warn again for the same confirmed values
        fakeNow += 20_000;
        harness.getCompleteButton(1).props.onClick?.();
        harness.render();
        harness.getCompleteButton(1).props.onClick?.();
        harness.render();
        expect(harness.getDialog()).toBeUndefined();
        expect(capturedUpdateMutate).toHaveBeenCalledTimes(3);

        // Adding sets well beyond the 3-set baseline (Set 4 -> ok, Set 5 -> spike)
        fakeNow += 20_000;
        harness.getButtonByText("+ Add Set").props.onClick?.();
        harness.getButtonByText("+ Add Set").props.onClick?.();
        harness.render();
        harness.getCompleteButton(5).props.onClick?.();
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
              previousSets: [
                { setNumber: 1, weight: 0, reps: 10 },
              ],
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
                { setNumber: 1, weight: 40, reps: 8 }, // Warmup (<60% of 100)
                { setNumber: 2, weight: 100, reps: 5 },
              ],
            },
            sets: [],
          },
        ],
      });

      const harness = createSessionPageHarness();
      harness.render();

      // Bodyweight exercise adding 10 kg belt should not raise a weight-ratio jump vs 0 kg
      harness.getWeightInput(1).props.onChange?.({ target: { value: "10" } });
      harness.getCompleteButton(1).props.onClick?.();
      harness.render();
      expect(harness.getDialog()).toBeUndefined();

      // Switch to Squat: replacing warmup weight at 60 kg (when previous Set 1 was 40 kg warmup) does not warn
      harness.getButtonByAriaLabel("Next exercise").props.onClick?.();
      harness.render();
      harness.getWeightInput(1).props.onChange?.({ target: { value: "60" } });
      harness.getCompleteButton(1).props.onClick?.();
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

      // Historical RIR shows alongside Set 1 previous performance without cluttering previous cell text
      const prevRir1 = findElements(
        initialTree,
        (el) => el.props["data-testid"] === "previous-rir-1"
      )[0];
      expect(prevRir1).toBeDefined();
      expect(getElementText(prevRir1.props.children)).toBe("Prev RIR 2");
      expect(getElementText(harness.getPreviousCell(1).props.children)).toBe("20.5 × 15");

      // Expand Set 1..4 RIR controls and verify valid boundaries 0, 1, 2, 10
      harness.getRirToggle(1).props.onClick?.();
      harness.getRirToggle(2).props.onClick?.();
      harness.getRirToggle(3).props.onClick?.();
      harness.getRirToggle(4).props.onClick?.();
      harness.render();

      harness.getRirInput(1).props.onChange?.({ target: { value: "0" } });
      harness.getRirInput(2).props.onChange?.({ target: { value: "1" } });
      harness.getRirInput(3).props.onChange?.({ target: { value: "2" } });
      harness.getRirInput(4).props.onChange?.({ target: { value: "10" } });
      harness.render();

      harness.getButtonByText("Save").props.onClick?.();
      expect(capturedUpdateMutate).toHaveBeenCalledTimes(1);
      const saved = capturedUpdateMutate.mock.calls[0][0] as WorkoutSession;
      expect(saved.exercises[0].sets.map((s) => s.rir)).toEqual([0, 1, 2, 10]);

      // Reject negative / non-numeric RIR at input and out-of-range (>10) at save/complete boundary
      jest.clearAllMocks();
      harness.getRirInput(1).props.onChange?.({ target: { value: "-1" } });
      harness.getRirInput(1).props.onChange?.({ target: { value: "2.5" } });
      harness.render();
      expect(harness.getRirInput(1).props.value).toBe("0");

      harness.getRirInput(1).props.onChange?.({ target: { value: "11" } });
      harness.render();
      expect(harness.getRirInput(1).props["aria-invalid"]).toBe(true);

      harness.getCompleteButton(1).props.onClick?.();
      harness.getButtonByText("Save").props.onClick?.();
      expect(capturedUpdateMutate).not.toHaveBeenCalled();
      expect(toast.error).toHaveBeenCalled();

      // Clearing RIR returns it cleanly to optional/omitted state
      harness.getRirInput(1).props.onChange?.({ target: { value: "" } });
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

      const prevCell = harness.getPreviousCell(1);
      expect(String(prevCell.props.className)).toContain("break-words");
      expect(String(prevCell.props.className)).not.toContain("truncate");

      // Preserve Clear set control inside the adaptive card
      const clearBtn = harness.getClearRepsButton(1);
      expect(clearBtn.props["aria-label"]).toBe("Clear reps for set 1");
    });
  });
});
