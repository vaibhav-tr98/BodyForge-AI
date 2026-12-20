import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import WorkoutSessionDetailPage from "../WorkoutSessionDetailPage";
import type { WorkoutSession } from "../../../types";

let mockSession: WorkoutSession | undefined;

jest.mock("@tanstack/react-query", () => ({
  useQuery: () => ({
    data: mockSession,
    isLoading: false,
    isError: false,
  }),
}));

jest.mock("react-router-dom", () => ({
  useParams: () => ({ id: "session-hist-1" }),
  Link: ({ children, to }: { children: ReactNode; to: string }) => (
    <a href={to}>{children}</a>
  ),
}));

jest.mock("../../../services/workoutSession.service", () => ({
  getWorkoutSession: jest.fn(),
}));

describe("WorkoutSessionDetailPage — Optional RIR Display", () => {
  it("displays recorded RIR on sets without inventing RIR for legacy sets", () => {
    mockSession = {
      id: "session-hist-1",
      workout: { _id: "w1", name: "Upper Strength" },
      startedAt: "2026-12-18T10:00:00.000Z",
      completedAt: "2026-12-18T10:45:00.000Z",
      status: "completed",
      createdAt: "2026-12-18T10:00:00.000Z",
      updatedAt: "2026-12-18T10:45:00.000Z",
      exercises: [
        {
          exerciseName: "Barbell Bench Press",
          plannedSets: 3,
          plannedReps: 8,
          plannedWeight: 80,
          sets: [
            { setNumber: 1, weight: 80, reps: 8, completed: true, rir: 2 },
            { setNumber: 2, weight: 80, reps: 8, completed: true, rir: 0 },
            { setNumber: 3, weight: 80, reps: 7, completed: true },
          ],
        },
      ],
    };

    const html = renderToStaticMarkup(<WorkoutSessionDetailPage />);
    expect(html).toContain('data-testid="history-set-rir-1"');
    expect(html).toContain("RIR 2");
    expect(html).toContain('data-testid="history-set-rir-2"');
    expect(html).toContain("RIR 0");
    expect(html).not.toContain('data-testid="history-set-rir-3"');
    expect(html).toContain("@container");
    expect(html).toContain("@[30rem]:grid-cols-");
    expect(html).not.toContain("whitespace-nowrap");
  });
});
