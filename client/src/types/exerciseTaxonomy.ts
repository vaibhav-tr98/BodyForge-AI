export const ACTIVITY_TYPES = [
  "strength",
  "cardio",
  "mobility",
  "conditioning",
] as const;

export type ActivityType = (typeof ACTIVITY_TYPES)[number];

export const BODY_PART_GROUPS = [
  "chest",
  "back",
  "shoulders",
  "arms",
  "legs",
  "core",
  "full_body",
] as const;

export type BodyPartGroup = (typeof BODY_PART_GROUPS)[number];

export const TARGET_MUSCLE_GROUPS = [
  "chest",
  "lats",
  "middle_back",
  "lower_back",
  "traps",
  "shoulders",
  "neck",
  "biceps",
  "triceps",
  "forearms",
  "quadriceps",
  "hamstrings",
  "glutes",
  "calves",
  "adductors",
  "abductors",
  "abdominals",
] as const;

export type TargetMuscleGroup = (typeof TARGET_MUSCLE_GROUPS)[number];

export const LEG_MUSCLE_GROUPS: readonly TargetMuscleGroup[] = [
  "quadriceps",
  "hamstrings",
  "glutes",
  "calves",
  "adductors",
  "abductors",
] as const;

export const BODY_PART_LABELS: Record<BodyPartGroup, string> = {
  chest: "Chest",
  back: "Back",
  shoulders: "Shoulders",
  arms: "Arms",
  legs: "Legs",
  core: "Core",
  full_body: "Full Body",
};

export const TARGET_MUSCLE_LABELS: Record<TargetMuscleGroup, string> = {
  chest: "Chest",
  lats: "Lats",
  middle_back: "Middle Back",
  lower_back: "Lower Back",
  traps: "Traps",
  shoulders: "Shoulders",
  neck: "Neck",
  biceps: "Biceps",
  triceps: "Triceps",
  forearms: "Forearms",
  quadriceps: "Quadriceps",
  hamstrings: "Hamstrings",
  glutes: "Glutes",
  calves: "Calves",
  adductors: "Adductors",
  abductors: "Abductors",
  abdominals: "Abdominals",
};

export const ACTIVITY_TYPE_LABELS: Record<ActivityType, string> = {
  strength: "Strength",
  cardio: "Cardio",
  mobility: "Mobility",
  conditioning: "Conditioning",
};

export const BODY_PART_TARGET_MUSCLES: Record<
  BodyPartGroup,
  readonly TargetMuscleGroup[]
> = {
  chest: ["chest"],
  back: ["lats", "middle_back", "lower_back", "traps"],
  shoulders: ["shoulders", "neck"],
  arms: ["biceps", "triceps", "forearms"],
  legs: LEG_MUSCLE_GROUPS,
  core: ["abdominals"],
  full_body: [],
};

export const BODY_PART_OPTIONS: ReadonlyArray<{
  value: BodyPartGroup;
  label: string;
}> = BODY_PART_GROUPS.map((value) => ({
  value,
  label: BODY_PART_LABELS[value],
}));

export const ACTIVITY_TYPE_OPTIONS: ReadonlyArray<{
  value: ActivityType;
  label: string;
}> = ACTIVITY_TYPES.map((value) => ({
  value,
  label: ACTIVITY_TYPE_LABELS[value],
}));

export function getTargetMusclesForBodyPart(
  bodyPart: BodyPartGroup | ""
): readonly TargetMuscleGroup[] {
  if (!bodyPart) {
    return [];
  }
  return BODY_PART_TARGET_MUSCLES[bodyPart] ?? [];
}

export function getTargetMuscleOptionsForBodyPart(
  bodyPart: BodyPartGroup | ""
): ReadonlyArray<{ value: TargetMuscleGroup; label: string }> {
  return getTargetMusclesForBodyPart(bodyPart).map((value) => ({
    value,
    label: TARGET_MUSCLE_LABELS[value],
  }));
}

export function filterCompatibleTargetMuscles(
  bodyPart: BodyPartGroup | "",
  selectedMuscles: readonly TargetMuscleGroup[]
): TargetMuscleGroup[] {
  if (!bodyPart || selectedMuscles.length === 0) {
    return [];
  }
  const allowed = new Set<TargetMuscleGroup>(getTargetMusclesForBodyPart(bodyPart));
  return selectedMuscles.filter((muscle) => allowed.has(muscle));
}

export function toggleTargetMuscleSelection(
  current: readonly TargetMuscleGroup[],
  muscle: TargetMuscleGroup
): TargetMuscleGroup[] {
  if (current.includes(muscle)) {
    return current.filter((item) => item !== muscle);
  }
  return [...current, muscle];
}
