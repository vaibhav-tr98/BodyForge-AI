import {
  ACTIVITY_TYPES,
  BODY_PART_GROUPS,
  LEG_MUSCLE_GROUPS,
  TARGET_MUSCLE_GROUPS,
  deriveExerciseTaxonomy,
  normalizeActivityType,
  normalizeBodyPartGroup,
  normalizeTargetMuscle,
  resolveActivityType,
  resolveLegacyMuscleFilter,
} from "../exerciseTaxonomy";

describe("Exercise Taxonomy Module", () => {
  it("exposes expected activity types, body-part groups, and leg muscle groups", () => {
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
  });

  it("maps every leg subgroup to the legs body-part group", () => {
    for (const legMuscle of LEG_MUSCLE_GROUPS) {
      const result = deriveExerciseTaxonomy({
        primaryMuscles: [legMuscle],
        secondaryMuscles: [],
        category: "strength",
      });
      expect(result.activityType).toBe("strength");
      expect(result.bodyParts).toEqual(["legs"]);
      expect(result.targetMuscles).toEqual([legMuscle]);
    }
  });

  it("maps all source upper-body and core muscles accurately into normalized groups", () => {
    const cases: Array<{
      source: string;
      expectedMuscle: (typeof TARGET_MUSCLE_GROUPS)[number];
      expectedBodyPart: (typeof BODY_PART_GROUPS)[number];
    }> = [
      { source: "chest", expectedMuscle: "chest", expectedBodyPart: "chest" },
      { source: "lats", expectedMuscle: "lats", expectedBodyPart: "back" },
      { source: "middle back", expectedMuscle: "middle_back", expectedBodyPart: "back" },
      { source: "lower back", expectedMuscle: "lower_back", expectedBodyPart: "back" },
      { source: "traps", expectedMuscle: "traps", expectedBodyPart: "back" },
      { source: "shoulders", expectedMuscle: "shoulders", expectedBodyPart: "shoulders" },
      { source: "neck", expectedMuscle: "neck", expectedBodyPart: "shoulders" },
      { source: "biceps", expectedMuscle: "biceps", expectedBodyPart: "arms" },
      { source: "triceps", expectedMuscle: "triceps", expectedBodyPart: "arms" },
      { source: "forearms", expectedMuscle: "forearms", expectedBodyPart: "arms" },
      { source: "abdominals", expectedMuscle: "abdominals", expectedBodyPart: "core" },
    ];

    for (const tc of cases) {
      const result = deriveExerciseTaxonomy({
        primaryMuscles: [tc.source],
        secondaryMuscles: [],
      });
      expect(result.targetMuscles).toEqual([tc.expectedMuscle]);
      expect(result.bodyParts).toEqual([tc.expectedBodyPart]);
      expect(result.activityType).toBe("strength");
    }
  });

  it("classifies compound exercises across multiple body-part and target muscle groups without duplication", () => {
    const benchPress = deriveExerciseTaxonomy({
      primaryMuscles: ["chest"],
      secondaryMuscles: ["shoulders", "triceps", "Chest"],
      category: "strength",
    });
    expect(benchPress.bodyParts).toEqual(["chest", "shoulders", "arms"]);
    expect(benchPress.targetMuscles).toEqual(["chest", "shoulders", "triceps"]);

    const pullUp = deriveExerciseTaxonomy({
      primaryMuscles: ["lats"],
      secondaryMuscles: ["biceps", "middle back"],
      category: "strength",
    });
    expect(pullUp.bodyParts).toEqual(["back", "arms"]);
    expect(pullUp.targetMuscles).toEqual(["lats", "biceps", "middle_back"]);

    const barbellSquat = deriveExerciseTaxonomy({
      primaryMuscles: ["quadriceps"],
      secondaryMuscles: ["calves", "glutes", "hamstrings", "lower back"],
      category: "strength",
    });
    expect(barbellSquat.bodyParts).toEqual(["back", "legs"]);
    expect(barbellSquat.targetMuscles).toEqual([
      "quadriceps",
      "calves",
      "glutes",
      "hamstrings",
      "lower_back",
    ]);

    const thruster = deriveExerciseTaxonomy({
      primaryMuscles: ["quadriceps"],
      secondaryMuscles: ["glutes", "shoulders", "triceps"],
      category: "olympic weightlifting",
    });
    expect(thruster.activityType).toBe("strength");
    expect(thruster.bodyParts).toEqual(["shoulders", "arms", "legs", "full_body"]);
    expect(thruster.targetMuscles).toEqual([
      "quadriceps",
      "glutes",
      "shoulders",
      "triceps",
    ]);
  });

  it("handles unknown muscle names safely while preserving valid mappings", () => {
    const mixed = deriveExerciseTaxonomy({
      primaryMuscles: ["quadriceps", "alien_muscle"],
      secondaryMuscles: ["unknown_stabilizer", "glutes", ""],
    });
    expect(mixed.bodyParts).toEqual(["legs"]);
    expect(mixed.targetMuscles).toEqual(["quadriceps", "glutes"]);

    const onlyUnknown = deriveExerciseTaxonomy({
      primaryMuscles: ["nonexistent_muscle"],
      secondaryMuscles: ["another_unknown"],
    });
    expect(onlyUnknown.bodyParts).toEqual([]);
    expect(onlyUnknown.targetMuscles).toEqual([]);
    expect(onlyUnknown.activityType).toBe("strength");
  });

  it("resolves activity types with strength default and future cardio/mobility/conditioning support", () => {
    expect(resolveActivityType(undefined)).toBe("strength");
    expect(resolveActivityType("strength")).toBe("strength");
    expect(resolveActivityType("powerlifting")).toBe("strength");
    expect(resolveActivityType("olympic weightlifting")).toBe("strength");
    expect(resolveActivityType("strongman")).toBe("strength");
    expect(resolveActivityType("unknown_category")).toBe("strength");
    expect(resolveActivityType("cardio")).toBe("cardio");
    expect(resolveActivityType("stretching")).toBe("mobility");
    expect(resolveActivityType("mobility")).toBe("mobility");
    expect(resolveActivityType("plyometrics")).toBe("conditioning");
    expect(resolveActivityType("conditioning")).toBe("conditioning");
    expect(resolveActivityType("cardio", "conditioning")).toBe("conditioning");
    expect(normalizeActivityType("Cardio")).toBe("cardio");
    expect(normalizeActivityType("invalid")).toBeNull();
  });

  it("normalizes bodyPart, targetMuscle, and legacy muscle filters deterministically", () => {
    expect(normalizeBodyPartGroup("Legs")).toBe("legs");
    expect(normalizeBodyPartGroup("full-body")).toBe("full_body");
    expect(normalizeBodyPartGroup("full body")).toBe("full_body");
    expect(normalizeBodyPartGroup("quadriceps")).toBeNull();

    expect(normalizeTargetMuscle("middle back")).toBe("middle_back");
    expect(normalizeTargetMuscle("lower-back")).toBe("lower_back");
    expect(normalizeTargetMuscle("abs")).toBe("abdominals");
    expect(normalizeTargetMuscle("quads")).toBe("quadriceps");
    expect(normalizeTargetMuscle("legs")).toBeNull();

    expect(resolveLegacyMuscleFilter("legs")).toEqual({
      kind: "bodyPart",
      bodyPart: "legs",
      legacyRawMuscles: [
        "legs",
        "quadriceps",
        "hamstrings",
        "glutes",
        "calves",
        "adductors",
        "abductors",
      ],
    });
    expect(resolveLegacyMuscleFilter("back")).toMatchObject({
      kind: "bodyPart",
      bodyPart: "back",
    });
    expect(resolveLegacyMuscleFilter("biceps")).toEqual({
      kind: "targetMuscle",
      targetMuscle: "biceps",
      legacyRawMuscles: ["biceps"],
    });
    expect(resolveLegacyMuscleFilter("serratus")).toEqual({
      kind: "raw",
      rawMuscle: "serratus",
    });
  });
});
