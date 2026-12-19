import React from "react";
import type { ReactElement, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ProgressPage from "../ProgressPage";
import type { ProgressEntry, ProgressSummary } from "../../types";

let mockSummary: ProgressSummary | undefined;
let mockHistory: ProgressEntry[] | undefined;

jest.mock("@tanstack/react-query", () => ({
  useQuery: ({ queryKey }: { queryKey: unknown[] }) => {
    const keyStr = JSON.stringify(queryKey);
    if (keyStr.includes("summary")) {
      return { data: mockSummary, isLoading: false, isError: false, error: null, refetch: jest.fn() };
    }
    if (keyStr.includes("history")) {
      return { data: mockHistory, isLoading: false, isError: false, error: null, refetch: jest.fn() };
    }
    return { data: undefined, isLoading: false, isError: false, error: null, refetch: jest.fn() };
  },
  useMutation: () => ({ mutate: jest.fn(), isPending: false }),
  useQueryClient: () => ({ invalidateQueries: jest.fn() }),
}));

jest.mock("react-hot-toast", () => ({
  __esModule: true,
  default: Object.assign(jest.fn(), { success: jest.fn(), error: jest.fn() }),
}));

jest.mock("../../services/api", () => ({
  getErrorMessage: (err: unknown) => (err instanceof Error ? err.message : "Error"),
}));

jest.mock("../../services/progress.service", () => ({
  getProgressHistory: jest.fn(),
  getProgressSummary: jest.fn(),
  createProgressEntry: jest.fn(),
  deleteProgressEntry: jest.fn(),
  updateProgressEntry: jest.fn(),
}));

jest.mock("../../components/common/PersonalRecordsSection", () => ({
  __esModule: true,
  default: () => <div data-testid="mock-prs" />,
}));

jest.mock("../../components/dashboard/ProgressAnalysisSection", () => ({
  ProgressAnalysisSection: () => <div data-testid="mock-analysis" />,
}));

jest.mock("react-chartjs-2", () => ({
  Line: () => <div data-testid="mock-line-chart" />,
}));

function findElements(
  node: ReactNode,
  predicate: (el: ReactElement<Record<string, unknown>>) => boolean
): ReactElement<Record<string, unknown>>[] {
  const results: ReactElement<Record<string, unknown>>[] = [];
  const walk = (n: ReactNode) => {
    if (!n || typeof n === "boolean" || typeof n === "string" || typeof n === "number") return;
    if (Array.isArray(n)) {
      n.forEach(walk);
      return;
    }
    const el = n as ReactElement<Record<string, unknown>>;
    if (typeof el === "object" && "type" in el && el.props) {
      if (predicate(el)) results.push(el);
      walk(el.props.children as ReactNode);
    }
  };
  walk(node);
  return results;
}

describe("ProgressPage — Empty State Onboarding", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("replaces empty dash summary cards with helpful onboarding state when no history exists", () => {
    mockSummary = {
      currentWeight: null,
      startingWeight: null,
      weightChange: null,
      weightChangePercentage: null,
      trend: "no_history",
      latestEntry: null,
      totalEntries: 0,
    };
    mockHistory = [];

    const html = renderToStaticMarkup(<ProgressPage />);
    expect(html).toContain('data-testid="progress-empty-onboarding"');
    expect(html).toContain("Start tracking your progress");
    expect(html).toContain(
      "Record your first body weight or measurement to start seeing trends over time."
    );
    expect(html).toContain("+ Add First Measurement");
    expect(html).not.toContain("Current Weight");
    expect(html).not.toContain("No History");
    expect(html).not.toContain('data-testid="mock-line-chart"');
  });

  it("focuses the measurement form when + Add First Measurement CTA is clicked and switches back to metrics tab", () => {
    mockSummary = {
      currentWeight: null,
      startingWeight: null,
      weightChange: null,
      weightChangePercentage: null,
      trend: "no_history",
      latestEntry: null,
      totalEntries: 0,
    };
    mockHistory = [];

    const focusSpy = jest.fn();
    const scrollSpy = jest.fn();
    const setTabSpy = jest.fn();

    const origUseState = React.useState;
    const origUseRef = React.useRef;
    let stateIdx = 0;
    let refIdx = 0;
    React.useState = (<T,>(init: T | (() => T)): [T, React.Dispatch<React.SetStateAction<T>>] => {
      const idx = stateIdx++;
      // activeTab is 8th useState in ProgressPage (index 7): simulate starting on "prs"
      if (idx === 7) {
        return ["prs" as unknown as T, setTabSpy as React.Dispatch<React.SetStateAction<T>>];
      }
      return [
        typeof init === "function" ? (init as () => T)() : init,
        jest.fn() as React.Dispatch<React.SetStateAction<T>>,
      ];
    }) as typeof React.useState;
    React.useRef = (() => {
      const idx = refIdx++;
      if (idx === 0) return { current: { focus: focusSpy } };
      return { current: { scrollIntoView: scrollSpy } };
    }) as typeof React.useRef;

    let tree: ReactNode;
    try {
      tree = ProgressPage();
    } finally {
      React.useState = origUseState;
      React.useRef = origUseRef;
    }

    const cta = findElements(
      tree,
      (el) => el.props.children === "+ Add First Measurement"
    )[0];
    expect(cta).toBeDefined();
    (cta.props.onClick as () => void)();

    expect(setTabSpy).toHaveBeenCalledWith("metrics");
    expect(focusSpy).toHaveBeenCalledTimes(1);
    expect(scrollSpy).toHaveBeenCalledTimes(1);
  });

  it("preserves existing summary stat cards and chart when measurement history exists", () => {
    mockSummary = {
      currentWeight: 78.5,
      startingWeight: 82.0,
      weightChange: -3.5,
      weightChangePercentage: -4.3,
      trend: "losing",
      latestEntry: null,
      totalEntries: 2,
    };
    mockHistory = [
      {
        _id: "e1",
        user: "u1",
        date: "2026-12-10",
        weight: 82,
        createdAt: "2026-12-10T10:00:00.000Z",
        updatedAt: "2026-12-10T10:00:00.000Z",
      },
      {
        _id: "e2",
        user: "u1",
        date: "2026-12-19",
        weight: 78.5,
        createdAt: "2026-12-19T10:00:00.000Z",
        updatedAt: "2026-12-19T10:00:00.000Z",
      },
    ];

    const html = renderToStaticMarkup(<ProgressPage />);
    expect(html).not.toContain('data-testid="progress-empty-onboarding"');
    expect(html).toContain("Current Weight");
    expect(html).toContain("78.5 kg");
    expect(html).toContain("Starting Weight");
    expect(html).toContain("82 kg");
    expect(html).toContain('data-testid="mock-line-chart"');
  });
});
