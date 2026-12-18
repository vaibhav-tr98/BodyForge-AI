import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ExerciseSelector } from "../components/ExerciseSelector";
import { api } from "../../../services/api";
import type {
  Exercise,
  PaginatedExercises,
} from "../../../services/exercise.service";

interface CapturedQueryCall {
  queryKey: readonly unknown[];
  queryFn: () => Promise<PaginatedExercises>;
}

interface MockQueryState {
  data?: PaginatedExercises;
  isLoading: boolean;
  isError: boolean;
  refetch: jest.Mock;
}

let capturedQueryCalls: CapturedQueryCall[] = [];
let mockQueryState: MockQueryState = {
  data: undefined,
  isLoading: false,
  isError: false,
  refetch: jest.fn(),
};

jest.mock("../../../services/api", () => ({
  api: {
    get: jest.fn(),
  },
  getErrorMessage: (err: unknown) =>
    err instanceof Error ? err.message : "Request failed",
}));

jest.mock("@tanstack/react-query", () => ({
  useQuery: (config: CapturedQueryCall) => {
    capturedQueryCalls.push(config);
    return mockQueryState;
  },
}));

interface ElementProps {
  id?: string;
  type?: string;
  placeholder?: string;
  value?: string;
  disabled?: boolean;
  "aria-label"?: string;
  "aria-pressed"?: boolean;
  "data-muscle"?: string;
  onChange?: (event: { target: { value: string } }) => void;
  onClick?: () => void;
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

function createSelectorHarness(
  onSelect: (exercise: Exercise) => void = jest.fn(),
  onCancel: () => void = jest.fn()
) {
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

    React.useState = (<T,>(
      init: T | (() => T)
    ): [T, React.Dispatch<React.SetStateAction<T>>] => {
      const idx = stateIdx++;
      if (!(idx in states)) {
        states[idx] = typeof init === "function" ? (init as () => T)() : init;
      }
      const setState: React.Dispatch<React.SetStateAction<T>> = (updater) => {
        states[idx] =
          typeof updater === "function"
            ? (updater as (prev: T) => T)(states[idx] as T)
            : updater;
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
      lastTree = ExerciseSelector({ onSelect, onCancel });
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
    getLastQuery: () => capturedQueryCalls[capturedQueryCalls.length - 1],
    getTree: () => lastTree,
    getMarkup: () => (lastTree ? renderToStaticMarkup(lastTree) : ""),
  };
}

const SAMPLE_EXERCISES: Exercise[] = [
  {
    id: "ex-squat",
    name: "Barbell Back Squat",
    category: "strength",
    equipment: "barbell",
    primaryMuscles: ["quadriceps"],
    secondaryMuscles: ["glutes", "hamstrings", "lower back"],
    activityType: "strength",
    bodyParts: ["back", "legs"],
    targetMuscles: ["quadriceps", "glutes", "hamstrings", "lower_back"],
    difficulty: "intermediate",
    instructions: ["Squat to parallel."],
  },
  {
    id: "ex-rdl",
    name: "Romanian Deadlift",
    category: "strength",
    equipment: "barbell",
    primaryMuscles: ["hamstrings"],
    secondaryMuscles: ["glutes", "lower back"],
    activityType: "strength",
    bodyParts: ["back", "legs"],
    targetMuscles: ["hamstrings", "glutes", "lower_back"],
    difficulty: "intermediate",
    instructions: ["Hinge at hips."],
  },
];

describe("ExerciseSelector — Hierarchical Taxonomy & Integration Behavior", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    capturedQueryCalls = [];
    mockQueryState = {
      data: {
        exercises: SAMPLE_EXERCISES,
        total: 2,
        page: 1,
        limit: 20,
        totalPages: 1,
      },
      isLoading: false,
      isError: false,
      refetch: jest.fn(),
    };
    (api.get as jest.Mock).mockResolvedValue({
      data: {
        success: true,
        data: mockQueryState.data,
      },
    });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("renders body-part options, hides target muscles initially, and serializes bodyPart=legs", async () => {
    const harness = createSelectorHarness();
    let tree = harness.render();

    const bodyPartSelect = findElements(
      tree,
      (el) => el.type === "select" && el.props["aria-label"] === "Filter by body part"
    )[0];
    expect(bodyPartSelect).toBeDefined();
    expect(
      findElements(tree, (el) => el.props["data-muscle"] !== undefined)
    ).toHaveLength(0);

    // Select Legs
    bodyPartSelect.props.onChange?.({ target: { value: "legs" } });
    tree = harness.render();

    const legMuscleButtons = findElements(
      tree,
      (el) => el.type === "button" && el.props["data-muscle"] !== undefined
    );
    expect(legMuscleButtons.map((b) => b.props["data-muscle"])).toEqual([
      "quadriceps",
      "hamstrings",
      "glutes",
      "calves",
      "adductors",
      "abductors",
    ]);

    const queryCall = harness.getLastQuery();
    await queryCall.queryFn();
    const [, config] = (api.get as jest.Mock).mock.calls[0];
    expect(config.params.toString()).toBe("bodyPart=legs&page=1&limit=20");
  });

  it("supports single and multiple target muscle selection, clearing, and body-part switching", async () => {
    const harness = createSelectorHarness();
    let tree = harness.render();

    // 1. Select Legs
    findElements(
      tree,
      (el) => el.type === "select" && el.props["aria-label"] === "Filter by body part"
    )[0].props.onChange?.({ target: { value: "legs" } });
    tree = harness.render();

    // 2. Select Quadriceps
    findElements(
      tree,
      (el) => el.type === "button" && el.props["data-muscle"] === "quadriceps"
    )[0].props.onClick?.();
    tree = harness.render();

    const quadBtn = findElements(
      tree,
      (el) => el.type === "button" && el.props["data-muscle"] === "quadriceps"
    )[0];
    expect(quadBtn.props["aria-pressed"]).toBe(true);

    await harness.getLastQuery().queryFn();
    expect(
      (api.get as jest.Mock).mock.calls[0][1].params.toString()
    ).toBe("bodyPart=legs&targetMuscles=quadriceps&page=1&limit=20");

    // 3. Also select Hamstrings (multi-select)
    findElements(
      tree,
      (el) => el.type === "button" && el.props["data-muscle"] === "hamstrings"
    )[0].props.onClick?.();
    tree = harness.render();

    await harness.getLastQuery().queryFn();
    expect(
      (api.get as jest.Mock).mock.calls[1][1].params.toString()
    ).toBe(
      "bodyPart=legs&targetMuscles=quadriceps&targetMuscles=hamstrings&page=1&limit=20"
    );

    // 4. Clear target muscles via "All Legs" button
    const clearBtn = findElements(
      tree,
      (el) =>
        el.type === "button" &&
        getElementText(el.props.children) === "All Legs"
    )[0];
    clearBtn.props.onClick?.();
    tree = harness.render();
    expect(clearBtn).toBeDefined();

    await harness.getLastQuery().queryFn();
    expect(
      (api.get as jest.Mock).mock.calls[2][1].params.toString()
    ).toBe("bodyPart=legs&page=1&limit=20");

    // 5. Re-select Quadriceps, then switch body part to Back -> clears incompatible muscles
    findElements(
      tree,
      (el) => el.type === "button" && el.props["data-muscle"] === "quadriceps"
    )[0].props.onClick?.();
    tree = harness.render();

    findElements(
      tree,
      (el) => el.type === "select" && el.props["aria-label"] === "Filter by body part"
    )[0].props.onChange?.({ target: { value: "back" } });
    tree = harness.render();

    const backMuscles = findElements(
      tree,
      (el) => el.type === "button" && el.props["data-muscle"] !== undefined
    );
    expect(backMuscles.map((b) => b.props["data-muscle"])).toEqual([
      "lats",
      "middle_back",
      "lower_back",
      "traps",
    ]);

    await harness.getLastQuery().queryFn();
    expect(
      (api.get as jest.Mock).mock.calls[3][1].params.toString()
    ).toBe("bodyPart=back&page=1&limit=20");

    // 6. Switch body part to All -> clears bodyPart & targetMuscles
    findElements(
      tree,
      (el) => el.type === "select" && el.props["aria-label"] === "Filter by body part"
    )[0].props.onChange?.({ target: { value: "" } });
    tree = harness.render();
    expect(
      findElements(tree, (el) => el.props["data-muscle"] !== undefined)
    ).toHaveLength(0);

    await harness.getLastQuery().queryFn();
    expect(
      (api.get as jest.Mock).mock.calls[4][1].params.toString()
    ).toBe("page=1&limit=20");
  });

  it("combines search, equipment, difficulty, and taxonomy filters and resets page on filter changes", async () => {
    mockQueryState = {
      data: {
        exercises: SAMPLE_EXERCISES,
        total: 40,
        page: 1,
        limit: 20,
        totalPages: 2,
      },
      isLoading: false,
      isError: false,
      refetch: jest.fn(),
    };

    const harness = createSelectorHarness();
    let tree = harness.render();
    const initialKey = JSON.stringify(harness.getLastQuery().queryKey);

    // Move to page 2
    const nextBtn = findElements(
      tree,
      (el) => el.type === "button" && getElementText(el.props.children) === "Next"
    )[0];
    nextBtn.props.onClick?.();
    tree = harness.render();
    const page2Key = JSON.stringify(harness.getLastQuery().queryKey);
    expect(page2Key).not.toBe(initialKey);
    expect(page2Key).toContain('"page":2');

    // Change bodyPart -> resets page to 1
    findElements(
      tree,
      (el) => el.type === "select" && el.props["aria-label"] === "Filter by body part"
    )[0].props.onChange?.({ target: { value: "legs" } });
    tree = harness.render();
    expect(JSON.stringify(harness.getLastQuery().queryKey)).toContain('"page":1');

    // Move to page 2 again, then toggle target muscle -> resets page to 1
    findElements(
      tree,
      (el) => el.type === "button" && getElementText(el.props.children) === "Next"
    )[0].props.onClick?.();
    tree = harness.render();
    expect(JSON.stringify(harness.getLastQuery().queryKey)).toContain('"page":2');

    findElements(
      tree,
      (el) => el.type === "button" && el.props["data-muscle"] === "quadriceps"
    )[0].props.onClick?.();
    tree = harness.render();
    expect(JSON.stringify(harness.getLastQuery().queryKey)).toContain('"page":1');

    // Combine equipment + difficulty + debounced search
    findElements(
      tree,
      (el) => el.type === "select" && el.props["aria-label"] === "Filter by equipment"
    )[0].props.onChange?.({ target: { value: "barbell" } });
    tree = harness.render();

    findElements(
      tree,
      (el) => el.type === "select" && el.props["aria-label"] === "Filter by difficulty"
    )[0].props.onChange?.({ target: { value: "intermediate" } });
    tree = harness.render();

    const searchInput = findElements(
      tree,
      (el) => el.type === "input" && el.props.placeholder === "Search exercises..."
    )[0];
    searchInput.props.onChange?.({ target: { value: "squat" } });
    harness.render();
    jest.advanceTimersByTime(300);
    harness.render();

    const combinedKey = harness.getLastQuery().queryKey;
    expect(JSON.stringify(combinedKey)).toContain('"q":"squat"');
    expect(JSON.stringify(combinedKey)).toContain('"bodyPart":"legs"');
    expect(JSON.stringify(combinedKey)).toContain('"targetMuscles":["quadriceps"]');
    expect(JSON.stringify(combinedKey)).toContain('"equipment":"barbell"');
    expect(JSON.stringify(combinedKey)).toContain('"difficulty":"intermediate"');
    expect(JSON.stringify(combinedKey)).toContain('"page":1');

    await harness.getLastQuery().queryFn();
    expect(
      (api.get as jest.Mock).mock.calls[0][1].params.toString()
    ).toBe(
      "q=squat&bodyPart=legs&targetMuscles=quadriceps&equipment=barbell&difficulty=intermediate&page=1&limit=20"
    );
  });

  it("renders loading, error with retry, empty states, and supports exercise selection & cancel", () => {
    const onSelect = jest.fn();
    const onCancel = jest.fn();
    const refetchMock = jest.fn();

    // Loading state
    mockQueryState = { isLoading: true, isError: false, refetch: refetchMock };
    let harness = createSelectorHarness(onSelect, onCancel);
    harness.render();
    expect(harness.getMarkup()).toContain("Loading exercises...");

    // Error state & retry button
    mockQueryState = { isLoading: false, isError: true, refetch: refetchMock };
    harness = createSelectorHarness(onSelect, onCancel);
    let tree = harness.render();
    expect(harness.getMarkup()).toContain("Failed to load exercises");
    const retryBtn = findElements(
      tree,
      (el) => el.type === "button" && getElementText(el.props.children).includes("Retry")
    )[0];
    retryBtn.props.onClick?.();
    expect(refetchMock).toHaveBeenCalledTimes(1);

    // Empty state
    mockQueryState = {
      data: { exercises: [], total: 0, page: 1, limit: 20, totalPages: 0 },
      isLoading: false,
      isError: false,
      refetch: refetchMock,
    };
    harness = createSelectorHarness(onSelect, onCancel);
    harness.render();
    expect(harness.getMarkup()).toContain("No exercises found");

    // Populated selection + cancel
    mockQueryState = {
      data: {
        exercises: SAMPLE_EXERCISES,
        total: 2,
        page: 1,
        limit: 20,
        totalPages: 1,
      },
      isLoading: false,
      isError: false,
      refetch: refetchMock,
    };
    harness = createSelectorHarness(onSelect, onCancel);
    tree = harness.render();
    expect(harness.getMarkup()).toContain("Barbell Back Squat");
    expect(harness.getMarkup()).toContain("Romanian Deadlift");

    const squatBtn = findElements(
      tree,
      (el) =>
        el.type === "button" &&
        getElementText(el.props.children).includes("Barbell Back Squat")
    )[0];
    squatBtn.props.onClick?.();
    expect(onSelect).toHaveBeenCalledWith(SAMPLE_EXERCISES[0]);

    const closeBtn = findElements(
      tree,
      (el) =>
        el.type === "button" && el.props["aria-label"] === "Close exercise selector"
    )[0];
    closeBtn.props.onClick?.();
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
