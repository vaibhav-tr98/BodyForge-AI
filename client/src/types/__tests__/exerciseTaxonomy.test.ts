import {
  ACTIVITY_TYPES,
  BODY_PART_GROUPS,
  BODY_PART_LABELS,
  BODY_PART_OPTIONS,
  LEG_MUSCLE_GROUPS,
  TARGET_MUSCLE_GROUPS,
  TARGET_MUSCLE_LABELS,
  filterCompatibleTargetMuscles,
  getTargetMuscleOptionsForBodyPart,
  getTargetMusclesForBodyPart,
  toggleTargetMuscleSelection,
} from "../exerciseTaxonomy";

describe("Frontend Exercise Taxonomy Contract", () => {
  it("matches backend taxonomy enums and maintains separate UI labels", () => {
    expect(ACTIVITY_TYPES).toEqual(["strength", "cardio", "mobility", "conditioning"]);
    expect(BODY_PART_GROUPS).toEqual([
      "chest",
      "back",
      "shoulders",
      "arms",
      "legs",
      "core",
      "full_body",
    ]);
    expect(LEG_MUSCLE_GROUPS).toEqual([
      "quadriceps",
      "hamstrings",
      "glutes",
      "calves",
      "adductors",
      "abductors",
    ]);
    expect(TARGET_MUSCLE_GROUPS).toHaveLength(17);

    expect(BODY_PART_LABELS.full_body).toBe("Full Body");
    expect(TARGET_MUSCLE_LABELS.middle_back).toBe("Middle Back");
    expect(TARGET_MUSCLE_LABELS.lower_back).toBe("Lower Back");
    expect(BODY_PART_OPTIONS.map((o) => o.value)).toEqual([...BODY_PART_GROUPS]);
  });

  it("maps each body-part group to its corresponding target muscle groups", () => {
    expect(getTargetMusclesForBodyPart("")).toEqual([]);
    expect(getTargetMusclesForBodyPart("legs")).toEqual(LEG_MUSCLE_GROUPS);
    expect(getTargetMusclesForBodyPart("back")).toEqual([
      "lats",
      "middle_back",
      "lower_back",
      "traps",
    ]);
    expect(getTargetMusclesForBodyPart("arms")).toEqual([
      "biceps",
      "triceps",
      "forearms",
    ]);
    expect(getTargetMusclesForBodyPart("shoulders")).toEqual(["shoulders", "neck"]);
    expect(getTargetMusclesForBodyPart("chest")).toEqual(["chest"]);
    expect(getTargetMusclesForBodyPart("core")).toEqual(["abdominals"]);
    expect(getTargetMusclesForBodyPart("full_body")).toEqual([]);

    expect(getTargetMuscleOptionsForBodyPart("legs")).toEqual([
      { value: "quadriceps", label: "Quadriceps" },
      { value: "hamstrings", label: "Hamstrings" },
      { value: "glutes", label: "Glutes" },
      { value: "calves", label: "Calves" },
      { value: "adductors", label: "Adductors" },
      { value: "abductors", label: "Abductors" },
    ]);
  });

  it("clears incompatible target muscles when switching body parts or selecting All", () => {
    expect(
      filterCompatibleTargetMuscles("legs", ["quadriceps", "hamstrings"])
    ).toEqual(["quadriceps", "hamstrings"]);
    expect(
      filterCompatibleTargetMuscles("back", ["quadriceps", "hamstrings"])
    ).toEqual([]);
    expect(filterCompatibleTargetMuscles("", ["quadriceps"])).toEqual([]);
    expect(filterCompatibleTargetMuscles("full_body", ["quadriceps"])).toEqual([]);
  });

  it("toggles target muscle selections cleanly", () => {
    const step1 = toggleTargetMuscleSelection([], "quadriceps");
    expect(step1).toEqual(["quadriceps"]);
    const step2 = toggleTargetMuscleSelection(step1, "hamstrings");
    expect(step2).toEqual(["quadriceps", "hamstrings"]);
    const step3 = toggleTargetMuscleSelection(step2, "quadriceps");
    expect(step3).toEqual(["hamstrings"]);
  });
});
