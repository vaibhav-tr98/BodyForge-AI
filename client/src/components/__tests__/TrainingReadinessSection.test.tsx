import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import TrainingReadinessSection from "../dashboard/TrainingReadinessSection";
import type { TrainingReadiness } from "../../types";

let mockReadiness: TrainingReadiness | null | undefined;

jest.mock("../../services/api", () => ({
  api: { get: jest.fn(), post: jest.fn() },
  getErrorMessage: (err: unknown) => (err instanceof Error ? err.message : "Error"),
}));

jest.mock("@tanstack/react-query", () => ({
  useQuery: () => ({
    data: mockReadiness,
    isLoading: false,
  }),
}));

jest.mock("../dashboard/ReadinessAnalysisSection", () => ({
  ReadinessAnalysisSection: () => <div data-testid="mock-readiness-ai" />,
}));

describe("TrainingReadinessSection — Readiness Clarity & Missing-History vs Zero Score", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("displays '—' and 'NO HISTORY' rather than '0' when overall readiness has no history", () => {
    mockReadiness = {
      overallScore: 0,
      status: "no_history",
      recommendation: {
        muscleGroups: [],
        reason: "Build more training history to establish your readiness baseline.",
      },
      muscleGroups: [
        {
          muscle: "Chest",
          readinessScore: 100,
          status: "no_history",
          lastTrainedAt: null,
          daysSinceLastTrained: null,
          sessionsLast7Days: 0,
          sessionsLast14Days: 0,
        },
      ],
    };

    const origUseState = React.useState;
    let stateIdx = 0;
    React.useState = (<T,>(): [T, React.Dispatch<React.SetStateAction<T>>] => {
      const idx = stateIdx++;
      // Expand muscle breakdown (2nd useState) to verify per-muscle "No data" display
      if (idx === 1) return [true as unknown as T, jest.fn() as React.Dispatch<React.SetStateAction<T>>];
      return [false as unknown as T, jest.fn() as React.Dispatch<React.SetStateAction<T>>];
    }) as typeof React.useState;

    let html: string;
    try {
      html = renderToStaticMarkup(<TrainingReadinessSection />);
    } finally {
      React.useState = origUseState;
    }

    expect(html).toContain("NO HISTORY");
    expect(html).toContain("—");
    expect(html).toContain("No data");
    expect(html).not.toContain(">0<");
  });

  it("displays valid zero score accurately for fatigued muscles and explains difference between overall score and individual muscle score", () => {
    mockReadiness = {
      overallScore: 86,
      status: "ready",
      recommendation: {
        muscleGroups: ["Back", "Legs"],
        reason: "Based on your recent training, back and legs have had more time since their last recorded session.",
      },
      muscleGroups: [
        {
          muscle: "Chest",
          readinessScore: 0,
          status: "recent",
          lastTrainedAt: "2026-12-19T08:00:00.000Z",
          daysSinceLastTrained: 0,
          sessionsLast7Days: 2,
          sessionsLast14Days: 3,
        },
        {
          muscle: "Back",
          readinessScore: 100,
          status: "no_history",
          lastTrainedAt: null,
          daysSinceLastTrained: null,
          sessionsLast7Days: 0,
          sessionsLast14Days: 0,
        },
      ],
    };

    const origUseState = React.useState;
    let stateIdx = 0;
    React.useState = (<T,>(): [T, React.Dispatch<React.SetStateAction<T>>] => {
      const idx = stateIdx++;
      if (idx === 1) return [true as unknown as T, jest.fn() as React.Dispatch<React.SetStateAction<T>>];
      return [false as unknown as T, jest.fn() as React.Dispatch<React.SetStateAction<T>>];
    }) as typeof React.useState;

    let html: string;
    try {
      html = renderToStaticMarkup(<TrainingReadinessSection />);
    } finally {
      React.useState = origUseState;
    }

    expect(html).toContain("Training Recommendation");
    expect(html).toContain("Back + Legs");
    expect(html).toContain("Overall");
    expect(html).toContain("86");
    expect(html).toContain("0%");
    expect(html).toContain("No data");
    expect(html).toContain("averages all 7 muscle groups");
    expect(html).toContain("@container");
    expect(html).toContain("@[18rem]:grid-cols-2");
    expect(html).not.toContain("truncate");
  });

  it("displays overall 0 validly when status is 'recent' rather than 'no_history'", () => {
    mockReadiness = {
      overallScore: 0,
      status: "recent",
      recommendation: {
        muscleGroups: [],
        reason: "Most muscle groups were trained recently. Consider a rest day or a lighter session.",
      },
      muscleGroups: [],
    };

    const html = renderToStaticMarkup(<TrainingReadinessSection />);
    expect(html).toContain("RECOVERING");
    expect(html).toContain(">0<");
  });
});
