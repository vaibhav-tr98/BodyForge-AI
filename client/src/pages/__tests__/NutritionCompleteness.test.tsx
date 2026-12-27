import React from "react";
import type { ReactElement, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import NutritionPage from "../NutritionPage";
import NutritionTodaySection from "../../components/dashboard/NutritionTodaySection";
import { NutritionAnalysisSection } from "../../components/dashboard/NutritionAnalysisSection";
import { syncNutritionCachesAfterEntryMutation } from "../../utils/nutritionCache";
import type { NutritionOverview } from "../../types";

let mockOverview: NutritionOverview | undefined;
const mockDayStatusMutate = jest.fn();

jest.mock("@tanstack/react-query", () => ({
  useQuery: ({ queryKey }: { queryKey: unknown[] }) => {
    const keyStr = JSON.stringify(queryKey);
    if (keyStr.includes("today-overview")) {
      return { data: mockOverview, isLoading: false, isError: false, refetch: jest.fn() };
    }
    if (keyStr.includes("entries")) {
      return { data: [], isLoading: false, isError: false, refetch: jest.fn() };
    }
    return { data: undefined, isLoading: false, isError: false, refetch: jest.fn() };
  },
  useMutation: ({ mutationFn }: { mutationFn?: (...args: unknown[]) => unknown }) => {
    const fnStr = String(mutationFn ?? "");
    if (fnStr.includes("updateDayTrackingStatus")) {
      return { mutate: mockDayStatusMutate, isPending: false };
    }
    return { mutate: jest.fn(), isPending: false };
  },
  useQueryClient: () => ({
    invalidateQueries: jest.fn(),
  }),
}));

jest.mock("react-hot-toast", () => ({
  __esModule: true,
  default: Object.assign(jest.fn(), { success: jest.fn(), error: jest.fn() }),
}));

jest.mock("../../services/api", () => ({
  getErrorMessage: (err: unknown) => (err instanceof Error ? err.message : "Request failed"),
}));

jest.mock("../../components/nutrition/NaturalLanguageLogger", () => ({
  __esModule: true,
  default: () => null,
}));

jest.mock("../../components/nutrition/MealImageLogger", () => ({
  __esModule: true,
  default: () => null,
}));

jest.mock("../../components/nutrition/NutritionTrendsChart", () => ({
  __esModule: true,
  default: () => null,
}));

jest.mock("../../hooks/useNutritionAnalysis", () => ({
  useNutritionAnalysis: () => ({
    data: {
      summary:
        "Your logged food intake is currently incomplete or unconfirmed. I cannot accurately assess your full-day calorie intake yet.",
      positives: [],
      attention: [],
      nextAction: "Confirm day completeness when done.",
    },
    isLoading: false,
    isError: false,
    refetch: jest.fn(),
  }),
}));

jest.mock("../../services/nutrition.service", () => ({
  getNutritionEntries: jest.fn(),
  getTodayOverview: jest.fn(),
  createNutritionEntry: jest.fn(),
  updateNutritionEntry: jest.fn(),
  deleteNutritionEntry: jest.fn(),
  searchFoods: jest.fn(),
  updateDayTrackingStatus: jest.fn(),
}));

function buildOverview(overrides?: Partial<NutritionOverview>): NutritionOverview {
  return {
    date: "2026-12-19",
    nutrition: { calories: 358, protein: 24, carbs: 35, fat: 10 },
    entryCount: 1,
    trackingStatus: "unknown",
    isDayComplete: false,
    valuesAreEstimates: true,
    targetsAreEstimates: true,
    targets: { calories: 2200, protein: 160 },
    progress: { caloriesPercent: 16, proteinPercent: 15 },
    workout: { hasWorkout: true, workoutName: "Upper Strength" },
    status: { calories: "below_target", protein: "below_target" },
    ...overrides,
  };
}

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

describe("Nutrition Completeness & Estimate Trust UI", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("renders unconfirmed, partial, and complete states clearly in NutritionPage and Dashboard NutritionTodaySection", () => {
    // 1. Unknown state
    mockOverview = buildOverview({ trackingStatus: "unknown", isDayComplete: false });
    const unknownPageHtml = renderToStaticMarkup(<NutritionPage />);
    expect(unknownPageHtml).toContain("Completeness Unconfirmed");
    expect(unknownPageHtml).toContain("Calories (Est.)");
    expect(unknownPageHtml).toContain("estimated calorie target");

    const unknownDashHtml = renderToStaticMarkup(
      <MemoryRouter>
        <NutritionTodaySection />
      </MemoryRouter>
    );
    expect(unknownDashHtml).toContain("Log completeness unconfirmed");
    expect(unknownDashHtml).toContain("of est. target");

    // 2. Partial state
    mockOverview = buildOverview({ trackingStatus: "partial", isDayComplete: false });
    const partialPageHtml = renderToStaticMarkup(<NutritionPage />);
    expect(partialPageHtml).toContain("Partial Log (Still Logging)");
    const partialDashHtml = renderToStaticMarkup(
      <MemoryRouter>
        <NutritionTodaySection />
      </MemoryRouter>
    );
    expect(partialDashHtml).toContain("Partial log (still logging)");

    // 3. Complete state
    mockOverview = buildOverview({ trackingStatus: "complete", isDayComplete: true });
    const completePageHtml = renderToStaticMarkup(<NutritionPage />);
    expect(completePageHtml).toContain("Day Confirmed Complete");
    const completeDashHtml = renderToStaticMarkup(
      <MemoryRouter>
        <NutritionTodaySection />
      </MemoryRouter>
    );
    expect(completeDashHtml).toContain("Day confirmed complete");
  });

  it("invokes user-controlled day completion toggle and shows estimate disclaimer in NutritionAnalysisSection", () => {
    mockOverview = buildOverview({ trackingStatus: "unknown", isDayComplete: false });
    const origUseState = React.useState;
    const origUseId = React.useId;
    const origUseRef = React.useRef;
    let idCount = 0;
    React.useState = (<T,>(init: T | (() => T)): [T, React.Dispatch<React.SetStateAction<T>>] => [
      typeof init === "function" ? (init as () => T)() : init,
      jest.fn() as React.Dispatch<React.SetStateAction<T>>,
    ]) as typeof React.useState;
    React.useId = () => `id-${++idCount}`;
    React.useRef = (<T,>(init: T) => ({ current: init })) as typeof React.useRef;

    let tree: ReactNode;
    try {
      tree = NutritionPage();
    } finally {
      React.useState = origUseState;
      React.useId = origUseId;
      React.useRef = origUseRef;
    }

    const markCompleteBtn = findElements(
      tree,
      (el) => el.type === "button" && el.props.children === "Mark Day Complete"
    )[0];
    expect(markCompleteBtn).toBeDefined();
    (markCompleteBtn.props.onClick as () => void)();
    expect(mockDayStatusMutate).toHaveBeenCalledWith({
      targetDate: expect.any(String),
      trackingStatus: "complete",
    });

    const analysisHtml = renderToStaticMarkup(<NutritionAnalysisSection />);
    expect(analysisHtml).toContain(
      "Your logged food intake is currently incomplete or unconfirmed. I cannot accurately assess your full-day calorie intake yet."
    );
    expect(analysisHtml).toContain("profile-based estimates");
  });

  it("downgrades cached complete overview to partial and invalidates coach/nutrition queries on entry mutation", () => {
    const invalidateQueries = jest.fn();
    let overviewCache = buildOverview({
      date: "2026-12-19",
      trackingStatus: "complete",
      isDayComplete: true,
    });

    const mockClient = {
      invalidateQueries,
      setQueriesData: (_filter: unknown, updater: (prev: NutritionOverview | undefined) => NutritionOverview | undefined) => {
        overviewCache = updater(overviewCache) as NutritionOverview;
        return [];
      },
    } as unknown as Parameters<typeof syncNutritionCachesAfterEntryMutation>[0];

    syncNutritionCachesAfterEntryMutation(mockClient, ["2026-12-19"]);

    expect(overviewCache.trackingStatus).toBe("partial");
    expect(overviewCache.isDayComplete).toBe(false);
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ["nutrition"] });
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ["dailySummary"] });
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ["nutrition-analysis"] });
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ["ai-coaching"] });
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ["insight"] });

    // Unknown and partial states must stay untouched (never upgraded to complete)
    let unknownCache = buildOverview({
      date: "2026-12-18",
      trackingStatus: "unknown",
      isDayComplete: false,
    });
    syncNutritionCachesAfterEntryMutation(
      {
        invalidateQueries: jest.fn(),
        setQueriesData: ((_filter: unknown, updater: (prev: NutritionOverview | undefined) => NutritionOverview | undefined) => {
          unknownCache = updater(unknownCache) as NutritionOverview;
          return [];
        }) as unknown as Parameters<typeof syncNutritionCachesAfterEntryMutation>[0]["setQueriesData"],
      },
      ["2026-12-18"]
    );
    expect(unknownCache.trackingStatus).toBe("unknown");
    expect(unknownCache.isDayComplete).toBe(false);
  });
});
