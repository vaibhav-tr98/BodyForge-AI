export const ACTIVITY_TYPES = [
  "strength",
  "cardio",
  "mobility",
  "conditioning",
] as const;

export type ActivityType = (typeof ACTIVITY_TYPES)[number];

export const DEFAULT_ACTIVITY_TYPE: ActivityType = "strength";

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

export const MUSCLE_TO_BODY_PART: Record<TargetMuscleGroup, BodyPartGroup> = {
  chest: "chest",
  lats: "back",
  middle_back: "back",
  lower_back: "back",
  traps: "back",
  shoulders: "shoulders",
  neck: "shoulders",
  biceps: "arms",
  triceps: "arms",
  forearms: "arms",
  quadriceps: "legs",
  hamstrings: "legs",
  glutes: "legs",
  calves: "legs",
  adductors: "legs",
  abductors: "legs",
  abdominals: "core",
};

export const BODY_PART_TO_TARGET_MUSCLES: Record<
  Exclude<BodyPartGroup, "full_body">,
  readonly TargetMuscleGroup[]
> = {
  chest: ["chest"],
  back: ["lats", "middle_back", "lower_back", "traps"],
  shoulders: ["shoulders", "neck"],
  arms: ["biceps", "triceps", "forearms"],
  legs: LEG_MUSCLE_GROUPS,
  core: ["abdominals"],
};

const TARGET_MUSCLE_SET = new Set<string>(TARGET_MUSCLE_GROUPS);
const BODY_PART_SET = new Set<string>(BODY_PART_GROUPS);
const ACTIVITY_TYPE_SET = new Set<string>(ACTIVITY_TYPES);

const TARGET_MUSCLE_ALIASES: Record<string, TargetMuscleGroup> = {
  abs: "abdominals",
  abdominal: "abdominals",
  quads: "quadriceps",
  quad: "quadriceps",
  quadricep: "quadriceps",
  hamstring: "hamstrings",
  hams: "hamstrings",
  glute: "glutes",
  calf: "calves",
  adductor: "adductors",
  abductor: "abductors",
  pec: "chest",
  pecs: "chest",
  pectorals: "chest",
  delt: "shoulders",
  delts: "shoulders",
  deltoid: "shoulders",
  deltoids: "shoulders",
  shoulder: "shoulders",
  lat: "lats",
  trap: "traps",
  trapezius: "traps",
  bicep: "biceps",
  tricep: "triceps",
  forearm: "forearms",
};

const BODY_PART_ALIASES: Record<string, BodyPartGroup> = {
  leg: "legs",
  arm: "arms",
  shoulder: "shoulders",
  fullbody: "full_body",
};

const LEGACY_BODY_PART_ALIASES: Record<string, BodyPartGroup> = {
  ...BODY_PART_ALIASES,
  core: "core",
};

const RAW_MUSCLE_VARIANTS: Record<TargetMuscleGroup, readonly string[]> = {
  chest: ["chest"],
  lats: ["lats"],
  middle_back: ["middle_back", "middle back"],
  lower_back: ["lower_back", "lower back"],
  traps: ["traps"],
  shoulders: ["shoulders"],
  neck: ["neck"],
  biceps: ["biceps"],
  triceps: ["triceps"],
  forearms: ["forearms"],
  quadriceps: ["quadriceps"],
  hamstrings: ["hamstrings"],
  glutes: ["glutes"],
  calves: ["calves"],
  adductors: ["adductors"],
  abductors: ["abductors"],
  abdominals: ["abdominals"],
};

const UPPER_FULL_BODY_MOVERS = new Set<TargetMuscleGroup>([
  "chest",
  "shoulders",
  "lats",
  "middle_back",
]);

function normalizeToken(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw.trim().toLowerCase().replace(/[\s-]+/g, "_");
}

export function normalizeActivityType(raw: unknown): ActivityType | null {
  const token = normalizeToken(raw);
  if (!token) return null;
  if (ACTIVITY_TYPE_SET.has(token)) {
    return token as ActivityType;
  }
  return null;
}

export function resolveActivityType(
  category?: unknown,
  explicitActivityType?: unknown
): ActivityType {
  const explicit = normalizeActivityType(explicitActivityType);
  if (explicit) return explicit;

  const token = normalizeToken(category);
  if (token === "cardio") return "cardio";
  if (token === "mobility" || token === "stretching") return "mobility";
  if (token === "conditioning" || token === "plyometrics") return "conditioning";

  return DEFAULT_ACTIVITY_TYPE;
}

export function normalizeBodyPartGroup(raw: unknown): BodyPartGroup | null {
  const token = normalizeToken(raw);
  if (!token) return null;
  if (BODY_PART_SET.has(token)) {
    return token as BodyPartGroup;
  }
  return BODY_PART_ALIASES[token] ?? null;
}

export function normalizeTargetMuscle(raw: unknown): TargetMuscleGroup | null {
  const token = normalizeToken(raw);
  if (!token) return null;
  if (TARGET_MUSCLE_SET.has(token)) {
    return token as TargetMuscleGroup;
  }
  return TARGET_MUSCLE_ALIASES[token] ?? null;
}

export function getRawMuscleVariantsForTarget(
  muscle: TargetMuscleGroup
): readonly string[] {
  return RAW_MUSCLE_VARIANTS[muscle] ?? [muscle];
}

export function getRawMuscleVariantsForBodyPart(
  bodyPart: BodyPartGroup
): readonly string[] {
  if (bodyPart === "full_body") {
    return ["full_body", "full body"];
  }
  const targets = BODY_PART_TO_TARGET_MUSCLES[bodyPart];
  const variants = new Set<string>([bodyPart]);
  for (const target of targets) {
    for (const raw of getRawMuscleVariantsForTarget(target)) {
      variants.add(raw);
    }
  }
  return Array.from(variants);
}

export interface ExerciseTaxonomyMetadata {
  activityType: ActivityType;
  bodyParts: BodyPartGroup[];
  targetMuscles: TargetMuscleGroup[];
}

export function deriveExerciseTaxonomy(input: {
  primaryMuscles?: unknown[];
  secondaryMuscles?: unknown[];
  category?: unknown;
  activityType?: unknown;
}): ExerciseTaxonomyMetadata {
  const targetMuscles: TargetMuscleGroup[] = [];
  const seenTargets = new Set<TargetMuscleGroup>();
  const bodyPartSet = new Set<BodyPartGroup>();

  const allSourceMuscles = [
    ...(Array.isArray(input.primaryMuscles) ? input.primaryMuscles : []),
    ...(Array.isArray(input.secondaryMuscles) ? input.secondaryMuscles : []),
  ];

  for (const rawMuscle of allSourceMuscles) {
    const token = normalizeToken(rawMuscle);
    if (!token) continue;

    if (token === "full_body" || token === "fullbody" || token === "total_body") {
      bodyPartSet.add("full_body");
      continue;
    }

    const target = normalizeTargetMuscle(rawMuscle);
    if (!target) {
      // Safely ignore unknown muscle names without throwing or polluting enums
      continue;
    }

    if (!seenTargets.has(target)) {
      seenTargets.add(target);
      targetMuscles.push(target);
    }
    bodyPartSet.add(MUSCLE_TO_BODY_PART[target]);
  }

  // Classify multi-region exercises spanning lower body + upper-body movers as full_body
  // while keeping pure leg+lower-back movements (e.g. squats, RDLs) scoped accurately.
  if (
    bodyPartSet.has("legs") &&
    targetMuscles.some((m) => UPPER_FULL_BODY_MOVERS.has(m))
  ) {
    bodyPartSet.add("full_body");
  }

  const bodyParts = BODY_PART_GROUPS.filter((bp) => bodyPartSet.has(bp));

  return {
    activityType: resolveActivityType(input.category, input.activityType),
    bodyParts,
    targetMuscles,
  };
}

export type LegacyMuscleFilterResolution =
  | {
      kind: "bodyPart";
      bodyPart: BodyPartGroup;
      legacyRawMuscles: readonly string[];
    }
  | {
      kind: "targetMuscle";
      targetMuscle: TargetMuscleGroup;
      legacyRawMuscles: readonly string[];
    }
  | {
      kind: "raw";
      rawMuscle: string;
    };

export function resolveLegacyMuscleFilter(
  rawMuscle: string
): LegacyMuscleFilterResolution {
  const trimmed = rawMuscle.trim();
  const token = normalizeToken(trimmed);

  const directBodyPart =
    BODY_PART_SET.has(token)
      ? (token as BodyPartGroup)
      : LEGACY_BODY_PART_ALIASES[token] ?? null;

  if (directBodyPart) {
    return {
      kind: "bodyPart",
      bodyPart: directBodyPart,
      legacyRawMuscles: getRawMuscleVariantsForBodyPart(directBodyPart),
    };
  }

  const target = normalizeTargetMuscle(trimmed);
  if (target) {
    return {
      kind: "targetMuscle",
      targetMuscle: target,
      legacyRawMuscles: getRawMuscleVariantsForTarget(target),
    };
  }

  return {
    kind: "raw",
    rawMuscle: trimmed,
  };
}
