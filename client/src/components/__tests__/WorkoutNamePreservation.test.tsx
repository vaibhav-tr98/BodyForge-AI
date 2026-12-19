import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import WorkoutHistoryPage from "../../pages/workouts/WorkoutHistoryPage";

jest.mock("../../services/api", () => ({
  api: { get: jest.fn(), post: jest.fn() },
  getErrorMessage: (err: unknown) => (err instanceof Error ? err.message : "Error"),
}));

jest.mock("@tanstack/react-query", () => ({
  useQuery: () => ({
    data: {
      sessions: [
        {
          id: "sess-1",
          workout: {
            _id: "w-fat-burn",
            name: "Fat Burn — High Density Upper & Conditioning Block",
          },
          startedAt: "2026-12-18T10:00:00.000Z",
          completedAt: "2026-12-18T10:42:00.000Z",
          status: "completed",
          exercises: [
            {
              exerciseName: "Incline Dumbbell Press",
              plannedSets: 3,
              plannedReps: 10,
              sets: [{ setNumber: 1, weight: 30, reps: 10, completed: true }],
            },
          ],
          createdAt: "2026-12-18T10:00:00.000Z",
          updatedAt: "2026-12-18T10:42:00.000Z",
        },
      ],
      total: 1,
    },
    isLoading: false,
    isError: false,
    isFetching: false,
    error: null,
    refetch: jest.fn(),
  }),
  useMutation: () => ({ mutate: jest.fn(), isPending: false }),
  useQueryClient: () => ({ invalidateQueries: jest.fn() }),
}));

jest.mock("../../services/workoutSession.service", () => ({
  getWorkoutSessions: jest.fn(),
}));

describe("Workout Name Preservation (No Unintended Truncation)", () => {
  it("renders full distinguishing workout names in WorkoutHistoryPage without single-line truncation classes", () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <WorkoutHistoryPage />
      </MemoryRouter>
    );
    expect(html).toContain("Fat Burn — High Density Upper &amp; Conditioning Block");
    expect(html).not.toContain('h3 class="text-lg font-bold truncate');
  });
});
