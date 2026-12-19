import type { SessionExercise, SessionSet, WorkoutSession } from "../types";

export const REPS_DRAFT_ERROR_MESSAGE = "Enter valid reps (at least 1) before saving or completing a set.";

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

export function getPreviousSetDisplay(
  exercise: SessionExercise,
  setNumber: number
): string {
  const previousSets = exercise.progressionInsight?.previousSets;
  if (!Array.isArray(previousSets) || previousSets.length === 0) {
    return "—";
  }

  const matched = previousSets.find((s) => s.setNumber === setNumber);
  if (!matched) {
    return "—";
  }

  const weightLabel = matched.weight > 0 ? String(matched.weight) : "BW";
  return `${weightLabel} × ${matched.reps}`;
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
