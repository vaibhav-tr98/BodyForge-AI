import type {
  LatestPerformance,
  PreviousSetSnapshot,
  SessionExercise,
  SessionSet,
  WorkoutSession,
} from "../types";

export const REPS_DRAFT_ERROR_MESSAGE = "Enter valid reps (at least 1) before saving or completing a set.";
export const RIR_DRAFT_ERROR_MESSAGE = "Enter an optional RIR integer from 0 to 10 (or leave blank).";

export const WORKOUT_ANOMALY_THRESHOLDS = {
  WEIGHT_JUMP_RATIO: 0.2,
  REPS_JUMP_RATIO: 0.5,
  REPS_JUMP_MIN_DELTA: 5,
  WARMUP_WEIGHT_RATIO: 0.6,
  EXTRA_SET_MIN_DELTA: 2,
  EXTRA_SET_RATIO: 0.5,
} as const;

export const RAPID_SET_COMPLETION_THRESHOLD_MS = 10_000;
export const RIR_MIN = 0;
export const RIR_MAX = 10;

export interface HttpErrorLike {
  isAxiosError?: boolean;
  message?: string;
  response?: {
    status?: number;
  };
}

export function getHttpErrorStatus(err: unknown): number | undefined {
  if (!err || typeof err !== "object") return undefined;
  return (err as HttpErrorLike).response?.status;
}

export function isOfflineOrTransientNetworkError(err: unknown): boolean {
  const errObj = err && typeof err === "object" ? (err as HttpErrorLike) : null;
  const status = errObj?.response?.status;
  const isAxiosNetwork = Boolean(errObj?.isAxiosError && (!status || status >= 500 || status === 429));
  const isOfflineFlag = typeof navigator !== "undefined" && navigator.onLine === false;
  const isOfflineMessage = err instanceof Error && err.message === "offline";
  return isOfflineFlag || isOfflineMessage || isAxiosNetwork;
}

export function getRepsDraftKey(
  sessionId: string,
  exerciseIndex: number,
  setNumber: number
): string {
  return `${sessionId}:${exerciseIndex}:${setNumber}`;
}

export function isAllowedRepsInput(value: string): boolean {
  return value === "" || /^\d+$/.test(value);
}

export function parseValidRepsDraft(value: string): number | null {
  if (!/^\d+$/.test(value)) {
    return null;
  }
  const parsed = Number.parseInt(value, 10);
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    return null;
  }
  return parsed;
}

export function getExerciseSets(exercise: SessionExercise): SessionSet[] {
  if (exercise.sets.length > 0) {
    return exercise.sets.map((s) => ({ ...s }));
  }
  return Array.from({ length: exercise.plannedSets }, (_, i) => ({
    setNumber: i + 1,
    weight: exercise.plannedWeight || 0,
    reps: exercise.plannedReps,
    completed: false,
  }));
}

export function getDisplayedRepsValue(
  sessionId: string,
  exerciseIndex: number,
  set: SessionSet,
  repsDrafts: Record<string, string>
): string {
  const key = getRepsDraftKey(sessionId, exerciseIndex, set.setNumber);
  if (Object.prototype.hasOwnProperty.call(repsDrafts, key)) {
    return repsDrafts[key];
  }
  return set.reps !== undefined && set.reps !== null ? String(set.reps) : "";
}

export function isSetRepsDraftInvalid(
  sessionId: string,
  exerciseIndex: number,
  setNumber: number,
  repsDrafts: Record<string, string>
): boolean {
  const key = getRepsDraftKey(sessionId, exerciseIndex, setNumber);
  if (!Object.prototype.hasOwnProperty.call(repsDrafts, key)) {
    return false;
  }
  return parseValidRepsDraft(repsDrafts[key]) === null;
}

export function applyValidRepsDraftsToSession(
  session: WorkoutSession,
  repsDrafts: Record<string, string>
): WorkoutSession {
  let sessionChanged = false;

  const exercises = session.exercises.map((exercise, exIdx) => {
    const baseSets = getExerciseSets(exercise);
    let exerciseHasDraft = false;

    const updatedSets = baseSets.map((set) => {
      const key = getRepsDraftKey(session.id, exIdx, set.setNumber);
      if (!Object.prototype.hasOwnProperty.call(repsDrafts, key)) {
        return set;
      }
      const parsed = parseValidRepsDraft(repsDrafts[key]);
      if (parsed === null || parsed === set.reps) {
        return set;
      }
      exerciseHasDraft = true;
      sessionChanged = true;
      return { ...set, reps: parsed };
    });

    if (!exerciseHasDraft) {
      return exercise;
    }

    return {
      ...exercise,
      sets: updatedSets,
    };
  });

  if (!sessionChanged) {
    return session;
  }

  return {
    ...session,
    exercises,
  };
}

export type RepsValidationResult =
  | { valid: true; session: WorkoutSession }
  | { valid: false; error: string; exerciseIndex: number; setNumber: number };

export function validateSessionRepsDrafts(
  session: WorkoutSession,
  repsDrafts: Record<string, string>,
  target?: { exerciseIndex: number; setIdx: number }
): RepsValidationResult {
  if (target) {
    const targetExercise = session.exercises[target.exerciseIndex];
    if (targetExercise) {
      const targetSets = getExerciseSets(targetExercise);
      const targetSet = targetSets[target.setIdx];
      if (targetSet) {
        const key = getRepsDraftKey(session.id, target.exerciseIndex, targetSet.setNumber);
        if (Object.prototype.hasOwnProperty.call(repsDrafts, key)) {
          if (parseValidRepsDraft(repsDrafts[key]) === null) {
            return {
              valid: false,
              error: `Enter valid reps (at least 1) for ${targetExercise.exerciseName} Set ${targetSet.setNumber}.`,
              exerciseIndex: target.exerciseIndex,
              setNumber: targetSet.setNumber,
            };
          }
        } else if (!Number.isInteger(targetSet.reps) || targetSet.reps < 1) {
          return {
            valid: false,
            error: `Enter valid reps (at least 1) for ${targetExercise.exerciseName} Set ${targetSet.setNumber}.`,
            exerciseIndex: target.exerciseIndex,
            setNumber: targetSet.setNumber,
          };
        }
      }
    }
  }

  for (let exIdx = 0; exIdx < session.exercises.length; exIdx++) {
    const exercise = session.exercises[exIdx];
    const sets = getExerciseSets(exercise);
    for (const set of sets) {
      const key = getRepsDraftKey(session.id, exIdx, set.setNumber);
      if (Object.prototype.hasOwnProperty.call(repsDrafts, key)) {
        if (parseValidRepsDraft(repsDrafts[key]) === null) {
          return {
            valid: false,
            error: `Enter valid reps (at least 1) for ${exercise.exerciseName} Set ${set.setNumber}.`,
            exerciseIndex: exIdx,
            setNumber: set.setNumber,
          };
        }
      } else if (
        exercise.sets.length > 0 &&
        set.reps !== undefined &&
        (!Number.isInteger(set.reps) || set.reps < 1)
      ) {
        return {
          valid: false,
          error: `Enter valid reps (at least 1) for ${exercise.exerciseName} Set ${set.setNumber}.`,
          exerciseIndex: exIdx,
          setNumber: set.setNumber,
        };
      }
    }
  }

  return {
    valid: true,
    session: applyValidRepsDraftsToSession(session, repsDrafts),
  };
}

export function getNormalizedValidDrafts(
  session: WorkoutSession,
  repsDrafts: Record<string, string>
): Record<string, string> {
  const next: Record<string, string> = {};
  const prefix = `${session.id}:`;
  for (const [key, val] of Object.entries(repsDrafts)) {
    if (!key.startsWith(prefix)) continue;
    const parsed = parseValidRepsDraft(val);
    if (parsed === null) {
      next[key] = val;
    }
  }
  return next;
}

export interface ExerciseMatchCandidate {
  exerciseId?: string | null;
  exerciseName?: string | null;
}

export function normalizeExerciseName(name?: string | null): string {
  if (typeof name !== "string") return "";
  const collapsed = name.trim().replace(/\s+/g, " ").toLowerCase();
  if (!collapsed || !/[\p{L}\p{N}]/u.test(collapsed)) return "";
  return collapsed;
}

export function exercisesMatch(
  target: ExerciseMatchCandidate,
  candidate: ExerciseMatchCandidate
): boolean {
  const targetId = typeof target.exerciseId === "string" ? target.exerciseId.trim() : "";
  const candidateId = typeof candidate.exerciseId === "string" ? candidate.exerciseId.trim() : "";
  if (targetId && candidateId) {
    return targetId === candidateId;
  }
  const targetName = normalizeExerciseName(target.exerciseName);
  const candidateName = normalizeExerciseName(candidate.exerciseName);
  if (!targetName || !candidateName) return false;
  return targetName === candidateName;
}

function sanitizePreviousSets(sets: unknown): PreviousSetSnapshot[] {
  if (!Array.isArray(sets)) return [];
  return sets
    .filter((s): s is PreviousSetSnapshot => {
      if (!s || typeof s !== "object") return false;
      const item = s as Partial<PreviousSetSnapshot>;
      return (
        typeof item.setNumber === "number" &&
        Number.isInteger(item.setNumber) &&
        item.setNumber >= 1 &&
        typeof item.weight === "number" &&
        Number.isFinite(item.weight) &&
        item.weight >= 0 &&
        typeof item.reps === "number" &&
        Number.isInteger(item.reps) &&
        item.reps >= 1
      );
    })
    .map((s) => ({
      setNumber: s.setNumber,
      weight: s.weight,
      reps: s.reps,
      ...(typeof s.rir === "number" && Number.isInteger(s.rir) && s.rir >= RIR_MIN && s.rir <= RIR_MAX
        ? { rir: s.rir }
        : {}),
    }))
    .sort((a, b) => a.setNumber - b.setNumber);
}

export function getResolvedPreviousSets(
  exercise: SessionExercise,
  fallbackLatestPerformance?: LatestPerformance | null
): PreviousSetSnapshot[] {
  const snapshotSets = sanitizePreviousSets(exercise.progressionInsight?.previousSets);
  if (snapshotSets.length > 0) {
    return snapshotSets;
  }
  return sanitizePreviousSets(fallbackLatestPerformance?.sets);
}

export function formatPreviousSessionSummary(previousSets: PreviousSetSnapshot[]): string {
  if (previousSets.length === 0) return "";
  const setsCount = previousSets.length;
  const setsLabel = `${setsCount} ${setsCount === 1 ? "set" : "sets"}`;
  const firstWeight = previousSets[0].weight;
  const allSameWeight = previousSets.every((s) => s.weight === firstWeight);

  if (allSameWeight) {
    const weightLabel = firstWeight > 0 ? `${firstWeight} kg` : "Bodyweight";
    const repsList = previousSets.map((s) => s.reps).join(", ");
    return `${weightLabel} · ${setsLabel} (${repsList} reps)`;
  }

  const perSet = previousSets
    .map((s) => `${s.weight > 0 ? `${s.weight} kg` : "BW"} × ${s.reps}`)
    .join(", ");
  return `${setsLabel} · ${perSet}`;
}

export function getPreviousSetSnapshot(
  exercise: SessionExercise,
  setNumber: number,
  fallbackLatestPerformance?: LatestPerformance | null
): PreviousSetSnapshot | undefined {
  const previousSets = getResolvedPreviousSets(exercise, fallbackLatestPerformance);
  if (previousSets.length === 0) {
    return undefined;
  }
  return previousSets.find((s) => s.setNumber === setNumber);
}

export function getPreviousSetDisplay(
  exercise: SessionExercise,
  setNumber: number,
  fallbackLatestPerformance?: LatestPerformance | null
): string {
  const matched = getPreviousSetSnapshot(exercise, setNumber, fallbackLatestPerformance);
  if (!matched) {
    return "—";
  }

  const weightLabel = matched.weight > 0 ? String(matched.weight) : "BW";
  return `${weightLabel} × ${matched.reps}`;
}

export interface PrefillPreviousResult {
  session: WorkoutSession;
  matchedCount: number;
  appliedCount: number;
  skippedCount: number;
  totalCurrentSets: number;
  totalPreviousSets: number;
  appliedSetNumbers: number[];
}

export function computePrefillFromPrevious(
  session: WorkoutSession,
  exerciseIndex: number,
  options?: {
    fallbackLatestPerformance?: LatestPerformance | null;
    modifiedSetKeys?: ReadonlySet<string>;
    repsDrafts?: Record<string, string>;
    rirDrafts?: Record<string, string>;
  }
): PrefillPreviousResult {
  const exercise = session.exercises[exerciseIndex];
  if (!exercise) {
    return {
      session,
      matchedCount: 0,
      appliedCount: 0,
      skippedCount: 0,
      totalCurrentSets: 0,
      totalPreviousSets: 0,
      appliedSetNumbers: [],
    };
  }

  const previousSets = getResolvedPreviousSets(exercise, options?.fallbackLatestPerformance);
  const currentSets = getExerciseSets(exercise);
  if (previousSets.length === 0 || currentSets.length === 0) {
    return {
      session,
      matchedCount: 0,
      appliedCount: 0,
      skippedCount: 0,
      totalCurrentSets: currentSets.length,
      totalPreviousSets: previousSets.length,
      appliedSetNumbers: [],
    };
  }

  const previousByNumber = new Map<number, PreviousSetSnapshot>();
  for (const prev of previousSets) {
    previousByNumber.set(prev.setNumber, prev);
  }

  const modifiedSetKeys = options?.modifiedSetKeys;
  const repsDrafts = options?.repsDrafts;
  const rirDrafts = options?.rirDrafts;

  let matchedCount = 0;
  let skippedCount = 0;
  const appliedSetNumbers: number[] = [];

  const updatedSets = currentSets.map((set) => {
    const prevMatch = previousByNumber.get(set.setNumber);
    if (!prevMatch) {
      return set;
    }
    matchedCount += 1;

    const key = getRepsDraftKey(session.id, exerciseIndex, set.setNumber);
    const hasManualRepsDraft =
      repsDrafts !== undefined && Object.prototype.hasOwnProperty.call(repsDrafts, key);
    const hasManualRirDraft =
      rirDrafts !== undefined && Object.prototype.hasOwnProperty.call(rirDrafts, key);
    const isModified = Boolean(modifiedSetKeys?.has(key));

    if (set.completed || isModified || hasManualRepsDraft || hasManualRirDraft) {
      skippedCount += 1;
      return set;
    }

    appliedSetNumbers.push(set.setNumber);
    // Copy only weight & reps; never copy completion state or RIR from a previous session.
    return {
      ...set,
      weight: prevMatch.weight,
      reps: prevMatch.reps,
      completed: false,
    };
  });

  if (appliedSetNumbers.length === 0) {
    return {
      session,
      matchedCount,
      appliedCount: 0,
      skippedCount,
      totalCurrentSets: currentSets.length,
      totalPreviousSets: previousSets.length,
      appliedSetNumbers,
    };
  }

  const exercises = session.exercises.map((ex, idx) =>
    idx === exerciseIndex ? { ...ex, sets: updatedSets } : ex
  );

  // Deliberately do NOT assign executionOrder: prefilling drafts is not performing the exercise.
  return {
    session: { ...session, exercises },
    matchedCount,
    appliedCount: appliedSetNumbers.length,
    skippedCount,
    totalCurrentSets: currentSets.length,
    totalPreviousSets: previousSets.length,
    appliedSetNumbers,
  };
}

export type CopyPreviousSetResult =
  | { copied: true; session: WorkoutSession; weight: number; reps: number; sourceSetNumber: number }
  | { copied: false; reason: "no_source" | "completed_target" | "invalid_source" };

export function copyPreviousSetValues(
  session: WorkoutSession,
  exerciseIndex: number,
  targetSetIdx: number,
  repsDrafts?: Record<string, string>
): CopyPreviousSetResult {
  const exercise = session.exercises[exerciseIndex];
  if (!exercise || targetSetIdx < 1) {
    return { copied: false, reason: "no_source" };
  }

  const sets = getExerciseSets(exercise);
  const sourceSet = sets[targetSetIdx - 1];
  const targetSet = sets[targetSetIdx];
  if (!sourceSet || !targetSet) {
    return { copied: false, reason: "no_source" };
  }
  if (targetSet.completed) {
    return { copied: false, reason: "completed_target" };
  }

  const sourceKey = getRepsDraftKey(session.id, exerciseIndex, sourceSet.setNumber);
  let effectiveReps = sourceSet.reps;
  if (repsDrafts && Object.prototype.hasOwnProperty.call(repsDrafts, sourceKey)) {
    const parsedDraft = parseValidRepsDraft(repsDrafts[sourceKey]);
    if (parsedDraft === null) {
      return { copied: false, reason: "invalid_source" };
    }
    effectiveReps = parsedDraft;
  }

  if (!Number.isInteger(effectiveReps) || effectiveReps < 1) {
    return { copied: false, reason: "invalid_source" };
  }

  const safeWeight = Math.max(0, Number.isFinite(sourceSet.weight) ? sourceSet.weight : 0);
  const updatedSets = sets.map((s, idx) =>
    idx === targetSetIdx
      ? {
          ...s,
          weight: safeWeight,
          reps: effectiveReps,
          completed: false,
        }
      : s
  );

  const exercises = session.exercises.map((ex, idx) =>
    idx === exerciseIndex ? { ...ex, sets: updatedSets } : ex
  );

  // Deliberately preserve existing executionOrder without assigning it on an unstarted exercise.
  return {
    copied: true,
    session: { ...session, exercises },
    weight: safeWeight,
    reps: effectiveReps,
    sourceSetNumber: sourceSet.setNumber,
  };
}

export function getLegacyPreviousSummary(exercise: SessionExercise): string | null {
  const insight = exercise.progressionInsight;
  if (!insight || Array.isArray(insight.previousSets)) {
    return null;
  }

  const aggregateReps = insight.previousTotalReps ?? insight.previousReps;
  if (
    insight.previousWeight === undefined ||
    typeof aggregateReps !== "number" ||
    !Number.isFinite(aggregateReps) ||
    aggregateReps <= 0
  ) {
    return null;
  }

  const weightLabel = insight.previousWeight > 0 ? `${insight.previousWeight} kg` : "BW";
  return `${weightLabel} × ${aggregateReps} total reps`;
}

export function isAllowedRirInput(value: string): boolean {
  return value === "" || /^\d+$/.test(value);
}

export type RirParseResult =
  | { valid: true; rir: number | undefined }
  | { valid: false; error: string };

export function parseOptionalRirDraft(value: string): RirParseResult {
  const trimmed = value.trim();
  if (trimmed === "") {
    return { valid: true, rir: undefined };
  }
  if (!/^\d+$/.test(trimmed)) {
    return { valid: false, error: RIR_DRAFT_ERROR_MESSAGE };
  }
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(parsed) || parsed < RIR_MIN || parsed > RIR_MAX) {
    return { valid: false, error: RIR_DRAFT_ERROR_MESSAGE };
  }
  return { valid: true, rir: parsed };
}

export function getDisplayedRirValue(
  sessionId: string,
  exerciseIndex: number,
  set: SessionSet,
  rirDrafts: Record<string, string>
): string {
  const key = getRepsDraftKey(sessionId, exerciseIndex, set.setNumber);
  if (Object.prototype.hasOwnProperty.call(rirDrafts, key)) {
    return rirDrafts[key];
  }
  return typeof set.rir === "number" ? String(set.rir) : "";
}

export function isSetRirDraftInvalid(
  sessionId: string,
  exerciseIndex: number,
  setNumber: number,
  rirDrafts: Record<string, string>
): boolean {
  const key = getRepsDraftKey(sessionId, exerciseIndex, setNumber);
  if (!Object.prototype.hasOwnProperty.call(rirDrafts, key)) {
    return false;
  }
  return !parseOptionalRirDraft(rirDrafts[key]).valid;
}

export function validateSessionRirDrafts(
  session: WorkoutSession,
  rirDrafts: Record<string, string>,
  target?: { exerciseIndex: number; setIdx: number }
): RepsValidationResult {
  if (target) {
    const targetExercise = session.exercises[target.exerciseIndex];
    if (targetExercise) {
      const targetSet = getExerciseSets(targetExercise)[target.setIdx];
      if (targetSet) {
        const key = getRepsDraftKey(session.id, target.exerciseIndex, targetSet.setNumber);
        if (Object.prototype.hasOwnProperty.call(rirDrafts, key)) {
          if (!parseOptionalRirDraft(rirDrafts[key]).valid) {
            return {
              valid: false,
              error: `Enter RIR between 0 and 10 (or leave blank) for ${targetExercise.exerciseName} Set ${targetSet.setNumber}.`,
              exerciseIndex: target.exerciseIndex,
              setNumber: targetSet.setNumber,
            };
          }
        } else if (
          targetSet.rir !== undefined &&
          (!Number.isInteger(targetSet.rir) || targetSet.rir < RIR_MIN || targetSet.rir > RIR_MAX)
        ) {
          return {
            valid: false,
            error: `Enter RIR between 0 and 10 (or leave blank) for ${targetExercise.exerciseName} Set ${targetSet.setNumber}.`,
            exerciseIndex: target.exerciseIndex,
            setNumber: targetSet.setNumber,
          };
        }
      }
    }
  }

  for (let exIdx = 0; exIdx < session.exercises.length; exIdx++) {
    const exercise = session.exercises[exIdx];
    const sets = getExerciseSets(exercise);
    for (const set of sets) {
      const key = getRepsDraftKey(session.id, exIdx, set.setNumber);
      if (Object.prototype.hasOwnProperty.call(rirDrafts, key)) {
        if (!parseOptionalRirDraft(rirDrafts[key]).valid) {
          return {
            valid: false,
            error: `Enter RIR between 0 and 10 (or leave blank) for ${exercise.exerciseName} Set ${set.setNumber}.`,
            exerciseIndex: exIdx,
            setNumber: set.setNumber,
          };
        }
      } else if (
        exercise.sets.length > 0 &&
        set.rir !== undefined &&
        (!Number.isInteger(set.rir) || set.rir < RIR_MIN || set.rir > RIR_MAX)
      ) {
        return {
          valid: false,
          error: `Enter RIR between 0 and 10 (or leave blank) for ${exercise.exerciseName} Set ${set.setNumber}.`,
          exerciseIndex: exIdx,
          setNumber: set.setNumber,
        };
      }
    }
  }

  let changed = false;
  const exercises = session.exercises.map((exercise, exIdx) => {
    const baseSets = getExerciseSets(exercise);
    let exChanged = false;
    const updatedSets = baseSets.map((set) => {
      const key = getRepsDraftKey(session.id, exIdx, set.setNumber);
      if (!Object.prototype.hasOwnProperty.call(rirDrafts, key)) {
        return set;
      }
      const parsed = parseOptionalRirDraft(rirDrafts[key]);
      if (!parsed.valid) return set;
      if (parsed.rir === set.rir) return set;
      exChanged = true;
      changed = true;
      if (parsed.rir === undefined) {
        const nextSet = { ...set };
        delete nextSet.rir;
        return nextSet;
      }
      return { ...set, rir: parsed.rir };
    });
    return exChanged ? { ...exercise, sets: updatedSets } : exercise;
  });

  return {
    valid: true,
    session: changed ? { ...session, exercises } : session,
  };
}

export function getNormalizedValidRirDrafts(
  session: WorkoutSession,
  rirDrafts: Record<string, string>
): Record<string, string> {
  const next: Record<string, string> = {};
  const prefix = `${session.id}:`;
  for (const [key, val] of Object.entries(rirDrafts)) {
    if (!key.startsWith(prefix)) continue;
    if (!parseOptionalRirDraft(val).valid) {
      next[key] = val;
    }
  }
  return next;
}

export interface SetAnomalyDetectionResult {
  isAnomalous: boolean;
  reasons: string[];
  signature: string;
}

export function detectSetPerformanceAnomalies(
  exercise: SessionExercise,
  set: SessionSet,
  currentSetCount: number,
  thresholds = WORKOUT_ANOMALY_THRESHOLDS
): SetAnomalyDetectionResult {
  const reasons: string[] = [];
  const previousSets = Array.isArray(exercise.progressionInsight?.previousSets)
    ? exercise.progressionInsight.previousSets
    : [];

  const matchedPrevious = previousSets.find((s) => s.setNumber === set.setNumber);
  const prevMaxWeight = previousSets.reduce((max, s) => Math.max(max, s.weight || 0), 0);

  if (matchedPrevious) {
    const isPrevWarmup =
      prevMaxWeight > 0 &&
      matchedPrevious.weight > 0 &&
      matchedPrevious.weight < prevMaxWeight * thresholds.WARMUP_WEIGHT_RATIO;

    const isCurrentWarmup =
      matchedPrevious.weight > 0 &&
      set.weight > 0 &&
      set.weight < matchedPrevious.weight * thresholds.WARMUP_WEIGHT_RATIO;

    if (!isPrevWarmup && !isCurrentWarmup) {
      // Weight jump (>20% over previous corresponding working set); skip bodyweight comparisons (weight === 0)
      if (matchedPrevious.weight > 0 && set.weight > 0) {
        const weightRatioIncrease = (set.weight - matchedPrevious.weight) / matchedPrevious.weight;
        if (weightRatioIncrease > thresholds.WEIGHT_JUMP_RATIO) {
          reasons.push(
            `Weight jumped from ${matchedPrevious.weight} kg to ${set.weight} kg (+${Math.round(weightRatioIncrease * 100)}% vs previous Set ${set.setNumber}).`
          );
        }
      }

      // Reps jump (>50% AND >= +5 reps vs previous corresponding set)
      if (matchedPrevious.reps > 0) {
        const repDelta = set.reps - matchedPrevious.reps;
        const repRatioIncrease = repDelta / matchedPrevious.reps;
        if (
          repDelta >= thresholds.REPS_JUMP_MIN_DELTA &&
          repRatioIncrease > thresholds.REPS_JUMP_RATIO
        ) {
          reasons.push(
            `Reps jumped from ${matchedPrevious.reps} to ${set.reps} (+${repDelta} reps, +${Math.round(repRatioIncrease * 100)}% vs previous Set ${set.setNumber}).`
          );
        }
      }
    }
  }

  // Sudden increase in set count beyond established program / historical baseline
  const baselineSets = Math.max(exercise.plannedSets || 1, previousSets.length);
  const setSpikeDelta = Math.max(
    thresholds.EXTRA_SET_MIN_DELTA,
    Math.ceil(baselineSets * thresholds.EXTRA_SET_RATIO)
  );
  if (set.setNumber >= baselineSets + setSpikeDelta && set.setNumber > baselineSets) {
    reasons.push(
      `Set ${set.setNumber} exceeds your typical ${baselineSets}-set baseline (${previousSets.length > 0 ? `${previousSets.length} previous, ` : ""}${exercise.plannedSets} planned).`
    );
  }

  return {
    isAnomalous: reasons.length > 0,
    reasons,
    signature: `${set.setNumber}:${set.weight}:${set.reps}:${baselineSets}:${currentSetCount >= baselineSets + setSpikeDelta}`,
  };
}

export function getCurrentTimestampMs(): number {
  return Date.now();
}

export function isRapidSetCompletion(
  lastCompletedAtMs: number | null,
  currentTimestampMs: number = Date.now(),
  thresholdMs: number = RAPID_SET_COMPLETION_THRESHOLD_MS
): boolean {
  if (lastCompletedAtMs === null || !Number.isFinite(lastCompletedAtMs)) {
    return false;
  }
  const elapsed = currentTimestampMs - lastCompletedAtMs;
  return elapsed >= 0 && elapsed < thresholdMs;
}

export type ExerciseExecutionStatus = "not_started" | "in_progress" | "completed";

export function getSetActionKey(exerciseIndex: number, setIdx: number): string {
  return `${exerciseIndex}:${setIdx}`;
}

export function hasValidExecutionOrder(
  exercise: SessionExercise
): exercise is SessionExercise & { executionOrder: number } {
  return (
    typeof exercise.executionOrder === "number" &&
    Number.isInteger(exercise.executionOrder) &&
    exercise.executionOrder >= 1
  );
}

export function getNextExecutionOrder(exercises: SessionExercise[]): number {
  let maxOrder = 0;
  for (const exercise of exercises) {
    if (hasValidExecutionOrder(exercise) && exercise.executionOrder > maxOrder) {
      maxOrder = exercise.executionOrder;
    }
  }
  return maxOrder + 1;
}

export function ensureExerciseExecutionOrder(
  session: WorkoutSession,
  exerciseIndex: number
): WorkoutSession {
  const target = session.exercises[exerciseIndex];
  if (!target || hasValidExecutionOrder(target)) {
    return session;
  }

  const nextOrder = getNextExecutionOrder(session.exercises);
  const exercises = session.exercises.map((ex, idx) =>
    idx === exerciseIndex ? { ...ex, executionOrder: nextOrder } : ex
  );
  return { ...session, exercises };
}

export function getExerciseStatus(exercise: SessionExercise): ExerciseExecutionStatus {
  const sets = Array.isArray(exercise.sets) ? exercise.sets : [];
  const requiredSets = Math.max(1, exercise.plannedSets || 1);

  if (sets.length > 0 && sets.length >= requiredSets && sets.every((s) => s.completed)) {
    return "completed";
  }

  if (hasValidExecutionOrder(exercise) || sets.some((s) => s.completed)) {
    return "in_progress";
  }

  return "not_started";
}

export function getExerciseStatusLabel(status: ExerciseExecutionStatus): string {
  switch (status) {
    case "completed":
      return "Completed";
    case "in_progress":
      return "In Progress";
    default:
      return "Not Started";
  }
}
