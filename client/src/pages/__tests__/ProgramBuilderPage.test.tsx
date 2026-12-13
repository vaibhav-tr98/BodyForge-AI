import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ProgramBuilderPage from "../ProgramBuilderPage";
import { api } from "../../services/api";

const mockNavigate = jest.fn();
const mockInvalidateQueries = jest.fn(async () => undefined);

jest.mock("../../services/api", () => ({
  api: {
    get: jest.fn(),
    post: jest.fn(),
    patch: jest.fn(),
  },
  getErrorMessage: (err: unknown) => (err instanceof Error ? err.message : "Error"),
}));

jest.mock("react-router-dom", () => ({
  useNavigate: () => mockNavigate,
}));

jest.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({
    invalidateQueries: mockInvalidateQueries,
  }),
}));

jest.mock("react-hot-toast", () => ({
  __esModule: true,
  default: {
    success: jest.fn(),
    error: jest.fn(),
  },
}));

jest.mock("../../components/ui/Loader", () => ({
  __esModule: true,
  default: function MockLoader() {
    return <div data-testid="loader">Loading...</div>;
  },
}));

interface ElementProps {
  id?: string;
  placeholder?: string;
  value?: string;
  onChange?: (event: { target: { value: string } }) => void;
  onClick?: () => void | Promise<void>;
  children?: unknown;
}

function findElement(
  node: unknown,
  predicate: (el: React.ReactElement<ElementProps>) => boolean
): React.ReactElement<ElementProps> | null {
  if (!node) return null;
  if (Array.isArray(node)) {
    for (const child of node) {
      const match = findElement(child, predicate);
      if (match) return match;
    }
    return null;
  }
  if (!React.isValidElement<ElementProps>(node)) {
    return null;
  }
  if (predicate(node)) {
    return node;
  }
  return findElement(node.props.children, predicate);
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

function createProgramBuilderHarness() {
  const states: unknown[] = [];
  let effectRan = false;
  let lastTree: React.ReactElement | null = null;

  const origUseState = React.useState;
  const origUseEffect = React.useEffect;
  const origUseId = React.useId;

  function render(): React.ReactElement {
    let stateIdx = 0;
    let idIdx = 0;
    const pendingEffects: Array<() => void | (() => void)> = [];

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

    React.useEffect = ((effect: () => void | (() => void)) => {
      if (!effectRan) {
        pendingEffects.push(effect);
      }
    }) as typeof React.useEffect;

    React.useId = (() => `:r${++idIdx}:`) as typeof React.useId;

    try {
      lastTree = ProgramBuilderPage();
      if (!effectRan) {
        effectRan = true;
        for (const effect of pendingEffects) {
          effect();
        }
      }
      return lastTree;
    } finally {
      React.useState = origUseState;
      React.useEffect = origUseEffect;
      React.useId = origUseId;
    }
  }

  return {
    render,
    getTree: () => lastTree,
  };
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe("ProgramBuilderPage — Workout ID vs Display Label Selection", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("renders workout id (and _id fallback) as option values and submits identifiers instead of display names", async () => {
    (api.get as jest.Mock).mockResolvedValueOnce({
      data: {
        data: {
          workouts: [
            { id: "workout-id-123", name: "Upper Power Day" },
            { _id: "workout-legacy-456", name: "Lower Conditioning" },
          ],
        },
      },
    });
    (api.post as jest.Mock).mockResolvedValue({
      data: { data: { program: { id: "program-created-1" } } },
    });
    (api.patch as jest.Mock).mockResolvedValue({
      data: { data: { program: { id: "program-created-1", status: "active" } } },
    });

    const harness = createProgramBuilderHarness();
    harness.render();
    await flushMicrotasks();

    const loadedTree = harness.render();
    const html = renderToStaticMarkup(loadedTree);

    expect(html).toContain('<option value="workout-id-123">Upper Power Day</option>');
    expect(html).toContain('<option value="workout-legacy-456">Lower Conditioning</option>');

    const nameInput = findElement(
      loadedTree,
      (el) => el.type === "input" && el.props.placeholder === "e.g. 12-Week Hypertrophy"
    );
    expect(nameInput?.props.onChange).toBeDefined();
    nameInput?.props.onChange?.({ target: { value: "Strength Foundation" } });

    const day0Select = findElement(
      loadedTree,
      (el) => el.type === "select" && el.props.id === "week-0-day-0"
    );
    expect(day0Select?.props.onChange).toBeDefined();
    day0Select?.props.onChange?.({ target: { value: "workout-id-123" } });

    const day1Select = findElement(
      loadedTree,
      (el) => el.type === "select" && el.props.id === "week-0-day-1"
    );
    expect(day1Select?.props.onChange).toBeDefined();
    day1Select?.props.onChange?.({ target: { value: "workout-legacy-456" } });

    const updatedTree = harness.render();
    const activateButton = findElement(
      updatedTree,
      (el) => el.type === "button" && getElementText(el.props.children).includes("Activate Program")
    );
    expect(activateButton?.props.onClick).toBeDefined();

    await activateButton?.props.onClick?.();
    await flushMicrotasks();

    expect(api.post).toHaveBeenCalledTimes(1);
    const [postUrl, postBody] = (api.post as jest.Mock).mock.calls[0] as [
      string,
      {
        name: string;
        weeks: Array<{ days: Array<{ dayIndex: number; workoutId: string | null }> }>;
      }
    ];

    expect(postUrl).toBe("/api/programs");
    expect(postBody.name).toBe("Strength Foundation");
    expect(postBody.weeks[0].days[0]).toEqual({ dayIndex: 0, workoutId: "workout-id-123" });
    expect(postBody.weeks[0].days[1]).toEqual({ dayIndex: 1, workoutId: "workout-legacy-456" });
    expect(JSON.stringify(postBody)).not.toContain("Upper Power Day");
    expect(JSON.stringify(postBody)).not.toContain("Lower Conditioning");

    expect(api.patch).toHaveBeenCalledWith("/api/programs/program-created-1", { status: "active" });
    expect(mockInvalidateQueries).toHaveBeenCalledWith({ queryKey: ["programs"] });
    expect(mockNavigate).toHaveBeenCalledWith("/programs");
  });
});
