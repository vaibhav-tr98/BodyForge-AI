import { renderToStaticMarkup } from "react-dom/server";
import ProgressionTargetPreview from "../components/ProgressionTargetPreview";
import type { ProgressionResponse } from "../../../types";

interface MockQueryState {
  data?: ProgressionResponse;
  isLoading: boolean;
  isError: boolean;
}

let mockQueryState: MockQueryState = { isLoading: false, isError: false };
let lastQueryOptions: Record<string, unknown> | null = null;

jest.mock("../../../services/progression.service", () => ({
  getExerciseRecommendation: jest.fn(),
}));

jest.mock("@tanstack/react-query", () => ({
  useQuery: (options: Record<string, unknown>) => {
    lastQueryOptions = options;
    return mockQueryState;
  },
}));

describe("ProgressionTargetPreview", () => {
  beforeEach(() => {
    lastQueryOptions = null;
    mockQueryState = { isLoading: false, isError: false };
  });

  it("uses stable React Query key and caching options to prevent duplicate re-render fetches", () => {
    mockQueryState = { isLoading: true, isError: false };
    renderToStaticMarkup(
      <ProgressionTargetPreview
        exerciseName="Bench Press"
        plannedSets={3}
        plannedReps={10}
      />
    );

    expect(lastQueryOptions).toMatchObject({
      queryKey: ["progression", "recommendation", "Bench Press", 3, 10],
      enabled: true,
      staleTime: 5 * 60 * 1000,
      refetchOnWindowFocus: false,
      refetchOnMount: false,
      retry: 1,
    });
  });

  it("disables the query when parameters are invalid", () => {
    mockQueryState = { isLoading: false, isError: false };
    renderToStaticMarkup(
      <ProgressionTargetPreview exerciseName="   " plannedSets={0} plannedReps={10} />
    );
    expect(lastQueryOptions?.enabled).toBe(false);
  });

  it("renders a compact non-blocking loading skeleton", () => {
    mockQueryState = { isLoading: true, isError: false };
    const html = renderToStaticMarkup(
      <ProgressionTargetPreview
        exerciseName="Bench Press"
        plannedSets={3}
        plannedReps={10}
      />
    );

    expect(html).toContain('data-testid="progression-target-loading"');
    expect(html).toContain('role="status"');
    expect(html).toContain("animate-pulse");
  });

  it("renders a non-blocking unavailable state on API error", () => {
    mockQueryState = { isLoading: false, isError: true };
    const html = renderToStaticMarkup(
      <ProgressionTargetPreview
        exerciseName="Bench Press"
        plannedSets={3}
        plannedReps={10}
      />
    );

    expect(html).toContain('data-testid="progression-target-error"');
    expect(html).toContain("unavailable right now");
    expect(html).toContain("continue logging sets normally");
  });

  it("renders helpful starting guidance without fabricating weight or high confidence when history is missing", () => {
    mockQueryState = {
      isLoading: false,
      isError: false,
      data: {
        exerciseName: "Cable Fly",
        recommendation: null,
        reason: "No previous performance data for this exercise yet.",
        confidence: "low",
        basedOnSessions: 0,
        latestPerformance: null,
      },
    };

    const html = renderToStaticMarkup(
      <ProgressionTargetPreview
        exerciseName="Cable Fly"
        plannedSets={3}
        plannedReps={12}
      />
    );

    expect(html).toContain('data-testid="progression-target-empty"');
    expect(html).toContain("No history yet");
    expect(html).toContain("Based on 0 sessions.");
    expect(html).not.toContain("kg");
    expect(html).not.toContain("Confidence: High");
  });

  it("displays real deterministic weighted recommendation with confidence, session count, reason, and per-set previous performance", () => {
    mockQueryState = {
      isLoading: false,
      isError: false,
      data: {
        exerciseName: "Bench Press",
        recommendation: { weight: 62.5, sets: 3, minReps: 10, maxReps: 12 },
        reason: "Your estimated strength improved compared with the previous session.",
        confidence: "high",
        basedOnSessions: 5,
        latestPerformance: {
          weight: 60,
          setsCompleted: 3,
          totalReps: 33,
          sets: [
            { setNumber: 1, weight: 60, reps: 12 },
            { setNumber: 2, weight: 60, reps: 11 },
            { setNumber: 3, weight: 60, reps: 10 },
          ],
        },
      },
    };

    const html = renderToStaticMarkup(
      <ProgressionTargetPreview
        exerciseName="Bench Press"
        plannedSets={3}
        plannedReps={10}
      />
    );

    expect(html).toContain("Today&#x27;s Progression Target");
    expect(html).toContain("62.5 kg");
    expect(html).toContain("3 sets × 10–12 reps");
    expect(html).toContain("Confidence: High");
    expect(html).toContain("Based on 5 sessions.");
    expect(html).toContain("Why this target?");
    expect(html).toContain("Your estimated strength improved compared with the previous session.");
    expect(html).toContain("60 kg · 3 sets (12, 11, 10 reps)");
    expect(html).not.toContain("truncate");
  });

  it.each([
    ["low", "Confidence: Low", 1, "Based on 1 session."],
    ["medium", "Confidence: Medium", 3, "Based on 3 sessions."],
    ["high", "Confidence: High", 4, "Based on 4 sessions."],
  ] as const)(
    "renders %s confidence label and accurate session count (%s)",
    (confidence, expectedBadge, basedOnSessions, expectedSessionsText) => {
      mockQueryState = {
        isLoading: false,
        isError: false,
        data: {
          exerciseName: "Shoulder Press",
          recommendation: { weight: 40, sets: 3, minReps: 8, maxReps: 10 },
          reason: "Maintain 40 kg.",
          confidence,
          basedOnSessions,
          latestPerformance: { weight: 40, setsCompleted: 3, totalReps: 27 },
        },
      };

      const html = renderToStaticMarkup(
        <ProgressionTargetPreview
          exerciseName="Shoulder Press"
          plannedSets={3}
          plannedReps={8}
        />
      );

      expect(html).toContain(expectedBadge);
      expect(html).toContain(expectedSessionsText);
      expect(html).toContain("40 kg · 3 sets · 27 total reps");
    }
  );

  it("displays Bodyweight instead of 0 kg for bodyweight recommendations and previous performance", () => {
    mockQueryState = {
      isLoading: false,
      isError: false,
      data: {
        exerciseName: "Pull Up",
        recommendation: { weight: 0, sets: 3, minReps: 10, maxReps: 14 },
        reason: "Great progress on reps. Let's increase the rep target.",
        confidence: "medium",
        basedOnSessions: 2,
        latestPerformance: {
          weight: 0,
          setsCompleted: 3,
          totalReps: 30,
          sets: [
            { setNumber: 1, weight: 0, reps: 12 },
            { setNumber: 2, weight: 0, reps: 10 },
            { setNumber: 3, weight: 0, reps: 8 },
          ],
        },
      },
    };

    const html = renderToStaticMarkup(
      <ProgressionTargetPreview
        exerciseName="Pull Up"
        plannedSets={3}
        plannedReps={10}
      />
    );

    expect(html).toContain(">Bodyweight<");
    expect(html).not.toContain("0 kg");
    expect(html).toContain("Bodyweight · 3 sets (12, 10, 8 reps)");
  });

  it("supports embedded flush layout for workout session cards and rounded card layout otherwise", () => {
    mockQueryState = {
      isLoading: false,
      isError: false,
      data: {
        exerciseName: "Squat",
        recommendation: { weight: 100, sets: 1, minReps: 5, maxReps: 5 },
        reason: "Maintain 100 kg.",
        confidence: "high",
        basedOnSessions: 5,
        latestPerformance: null,
      },
    };

    const embeddedHtml = renderToStaticMarkup(
      <ProgressionTargetPreview
        exerciseName="Squat"
        plannedSets={1}
        plannedReps={5}
        variant="embedded"
      />
    );
    expect(embeddedHtml).toContain("border-b border-cyan-100");
    expect(embeddedHtml).toContain("1 set × 5 reps");

    const cardHtml = renderToStaticMarkup(
      <ProgressionTargetPreview
        exerciseName="Squat"
        plannedSets={1}
        plannedReps={5}
      />
    );
    expect(cardHtml).toContain("rounded-xl border border-cyan-100");
  });
});
