import { api } from "../api";
import {
  buildExerciseQueryKey,
  buildExerciseSearchParams,
  getExerciseById,
  getExercises,
} from "../exercise.service";

jest.mock("../api", () => ({
  api: {
    get: jest.fn(),
  },
}));

describe("exercise.service — Taxonomy Query Serialization & Query Keys", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("serializes bodyPart filter cleanly and omits blank optional params", () => {
    const sp = buildExerciseSearchParams({
      q: "   ",
      bodyPart: "legs",
      targetMuscles: [],
      equipment: "",
      difficulty: "",
      page: 1,
      limit: 20,
    });

    expect(sp.toString()).toBe("bodyPart=legs&page=1&limit=20");
  });

  it("serializes single and multiple targetMuscles as repeated query parameters", () => {
    const single = buildExerciseSearchParams({
      bodyPart: "legs",
      targetMuscles: ["quadriceps"],
      page: 1,
      limit: 20,
    });
    expect(single.toString()).toBe(
      "bodyPart=legs&targetMuscles=quadriceps&page=1&limit=20"
    );

    const multiple = buildExerciseSearchParams({
      bodyPart: "legs",
      targetMuscles: ["quadriceps", "hamstrings", "quadriceps"],
      page: 1,
      limit: 20,
    });
    expect(multiple.toString()).toBe(
      "bodyPart=legs&targetMuscles=quadriceps&targetMuscles=hamstrings&page=1&limit=20"
    );
  });

  it("serializes activityType alongside search, equipment, difficulty, and pagination", () => {
    const sp = buildExerciseSearchParams({
      q: "  squat ",
      bodyPart: "legs",
      targetMuscles: ["quadriceps", "glutes"],
      activityType: "strength",
      equipment: "barbell",
      difficulty: "intermediate",
      page: 2,
      limit: 10,
    });

    expect(sp.toString()).toBe(
      "q=squat&bodyPart=legs&targetMuscles=quadriceps&targetMuscles=glutes&activityType=strength&equipment=barbell&difficulty=intermediate&page=2&limit=10"
    );
  });

  it("builds distinct, order-invariant React Query keys across all filter dimensions", () => {
    const baseKey = buildExerciseQueryKey({
      q: "",
      bodyPart: "legs",
      targetMuscles: ["quadriceps", "hamstrings"],
      equipment: "barbell",
      difficulty: "intermediate",
      page: 1,
    });

    const reorderedMusclesKey = buildExerciseQueryKey({
      q: "",
      bodyPart: "legs",
      targetMuscles: ["hamstrings", "quadriceps"],
      equipment: "barbell",
      difficulty: "intermediate",
      page: 1,
    });

    const differentPageKey = buildExerciseQueryKey({
      q: "",
      bodyPart: "legs",
      targetMuscles: ["quadriceps", "hamstrings"],
      equipment: "barbell",
      difficulty: "intermediate",
      page: 2,
    });

    const differentBodyPartKey = buildExerciseQueryKey({
      q: "",
      bodyPart: "back",
      targetMuscles: [],
      equipment: "barbell",
      difficulty: "intermediate",
      page: 1,
    });

    expect(baseKey[0]).toBe("exercises");
    expect(JSON.stringify(baseKey)).toBe(JSON.stringify(reorderedMusclesKey));
    expect(JSON.stringify(baseKey)).not.toBe(JSON.stringify(differentPageKey));
    expect(JSON.stringify(baseKey)).not.toBe(JSON.stringify(differentBodyPartKey));
  });

  it("passes serialized URLSearchParams to api.get in getExercises and fetches by ID", async () => {
    (api.get as jest.Mock).mockResolvedValueOnce({
      data: {
        success: true,
        data: { exercises: [], total: 0, page: 1, limit: 20, totalPages: 0 },
      },
    });

    await getExercises({
      bodyPart: "legs",
      targetMuscles: ["quadriceps", "hamstrings"],
      page: 1,
      limit: 20,
    });

    expect(api.get).toHaveBeenCalledTimes(1);
    const [url, config] = (api.get as jest.Mock).mock.calls[0];
    expect(url).toBe("/api/exercises");
    expect(config.params).toBeInstanceOf(URLSearchParams);
    expect(config.params.toString()).toBe(
      "bodyPart=legs&targetMuscles=quadriceps&targetMuscles=hamstrings&page=1&limit=20"
    );

    const mockExercise = {
      id: "ex-1",
      name: "Squat",
      primaryMuscles: ["quadriceps"],
      secondaryMuscles: ["glutes"],
      activityType: "strength",
      bodyParts: ["legs"],
      targetMuscles: ["quadriceps", "glutes"],
      difficulty: "intermediate",
      instructions: ["Squat down"],
    };
    (api.get as jest.Mock).mockResolvedValueOnce({
      data: { success: true, data: { exercise: mockExercise } },
    });

    const single = await getExerciseById("ex-1");
    expect(api.get).toHaveBeenCalledWith("/api/exercises/ex-1");
    expect(single).toEqual(mockExercise);
  });
});
