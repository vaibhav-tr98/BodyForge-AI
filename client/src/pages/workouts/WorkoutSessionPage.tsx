import { useEffect, useState, useRef } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronLeft, Copy, History, X, Loader2, AlertTriangle, Clock, Trophy, CheckCircle, Dumbbell } from "lucide-react";
import { toast } from "react-hot-toast";
import { getWorkoutSession, updateWorkoutSession, completeWorkoutSession } from "../../services/workoutSession.service";
import { useSessionSyncState, discardLocal } from "../../lib/syncQueue";
import { useAuth } from "../../context/AuthContext";
import { getErrorMessage } from "../../services/api";
import { useVisualViewportKeyboard } from "../../hooks/useVisualViewportKeyboard";
import { useRestTimer } from "../../hooks/useRestTimer";
import { useKeepAwake } from "../../hooks/useKeepAwake";
import { useBackOverlay } from "../../hooks/useBackOverlay";
import { backButtonCoordinator, getHistoryIndex } from "../../services/nativeApp.service";
import { clearRestTimerForSession } from "../../services/restTimer.service";
import RestTimerCard from "../../components/workouts/RestTimerCard";
import Loader from "../../components/ui/Loader";
import ProgressionTargetPreview from "./components/ProgressionTargetPreview";
import type { LatestPerformance, ProgressionResponse, SessionSet, WorkoutSession } from "../../types";
import {
  computePrefillFromPrevious,
  copyPreviousSetValues,
  detectSetPerformanceAnomalies,
  ensureExerciseExecutionOrder,
  exercisesMatch,
  formatPreviousSessionSummary,
  getCurrentTimestampMs,
  getDisplayedRepsValue,
  getDisplayedRirValue,
  getExerciseSets,
  getExerciseStatus,
  getExerciseStatusLabel,
  getHttpErrorStatus,
  getLegacyPreviousSummary,
  getNormalizedValidDrafts,
  getNormalizedValidRirDrafts,
  getPreviousSetDisplay,
  getPreviousSetSnapshot,
  getRepsDraftKey,
  getResolvedPreviousSets,
  getSetActionKey,
  hasValidExecutionOrder,
  isAllowedRepsInput,
  isAllowedRirInput,
  isOfflineOrTransientNetworkError,
  isRapidSetCompletion,
  isSetRepsDraftInvalid,
  isSetRirDraftInvalid,
  parseOptionalRirDraft,
  parseValidRepsDraft,
  validateSessionRepsDrafts,
  validateSessionRirDrafts,
  type ExerciseExecutionStatus,
} from "../../utils/workoutSession";

const STATUS_BADGE_CLASSES: Record<ExerciseExecutionStatus, string> = {
  not_started: "bg-white/10 text-gray-200 border-white/20",
  in_progress: "bg-cyan-500/20 text-cyan-200 border-cyan-400/40",
  completed: "bg-emerald-500/20 text-emerald-200 border-emerald-400/40",
};

const OVERVIEW_ITEM_CLASSES: Record<ExerciseExecutionStatus, string> = {
  not_started: "bg-[#FFFFFF] border-[#E5E7EB] text-[#111827] hover:bg-[#F7F8FA]",
  in_progress: "bg-cyan-50 border-cyan-200 text-cyan-900 hover:bg-cyan-100/70",
  completed: "bg-emerald-50 border-emerald-200 text-emerald-900 hover:bg-emerald-100/70",
};

const OVERVIEW_PILL_CLASSES: Record<ExerciseExecutionStatus, string> = {
  not_started: "bg-[#FFFFFF] border-[#E5E7EB] text-[#374151]",
  in_progress: "bg-[#FFFFFF] border-cyan-300 text-cyan-800",
  completed: "bg-[#FFFFFF] border-emerald-300 text-emerald-800",
};

function WorkoutTimer({ startedAt }: { startedAt: string }) {
  const [elapsed, setElapsed] = useState(() => {
    return Math.max(0, Math.floor((Date.now() - new Date(startedAt).getTime()) / 1000));
  });

  useEffect(() => {
    const start = new Date(startedAt).getTime();
    const update = () => {
      setElapsed(Math.max(0, Math.floor((Date.now() - start) / 1000)));
    };

    update();
    const interval = setInterval(update, 1000);

    const handleVisibilityChange = () => {
      if (!document.hidden) update();
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [startedAt]);

  const h = Math.floor(elapsed / 3600);
  const m = Math.floor((elapsed % 3600) / 60);
  const s = Math.floor(elapsed % 60);

  if (h > 0) {
    return <>{h.toString().padStart(2, "0")}:{m.toString().padStart(2, "0")}:{s.toString().padStart(2, "0")}</>;
  }
  return <>{m.toString().padStart(2, "0")}:{s.toString().padStart(2, "0")}</>;
}

export default function WorkoutSessionPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const syncState = useSessionSyncState(id || "");
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [editedSession, setEditedSession] = useState<WorkoutSession | null>(null);
  const [repsDrafts, setRepsDrafts] = useState<Record<string, string>>({});
  const [rirDrafts, setRirDrafts] = useState<Record<string, string>>({});
  const [expandedRirKeys, setExpandedRirKeys] = useState<Record<string, boolean>>({});
  const [pendingConfirmation, setPendingConfirmation] = useState<{
    kind: "anomaly" | "rapid";
    exerciseIndex: number;
    setIdx: number;
    setNumber: number;
    reasons?: string[];
    signature?: string;
    validatedSession: WorkoutSession;
  } | null>(null);
  const [timerTrigger, setTimerTrigger] = useState(0);
  const [showLeaveConfirm, setShowLeaveConfirm] = useState(false);
  const [updatingSetKey, setUpdatingSetKey] = useState<string | null>(null);
  const [fallbackLatestByKey, setFallbackLatestByKey] = useState<Record<string, LatestPerformance>>({});
  const isTogglingRef = useRef(false);
  const localSessionRef = useRef<WorkoutSession | null>(null);
  const repsDraftsRef = useRef<Record<string, string>>({});
  const rirDraftsRef = useRef<Record<string, string>>({});
  const modifiedSetKeysRef = useRef<Set<string>>(new Set());
  const lastCompletedRef = useRef<{ exerciseIndex: number; atMs: number } | null>(null);
  const prevSessionIdRef = useRef<string | undefined>(id);
  const confirmedAnomalySignaturesRef = useRef<Record<string, string>>({});
  const lastSavedExercisesRef = useRef<{ sessionId: string; json: string } | null>(null);
  const suppressMouseUpSelectRef = useRef<HTMLInputElement | null>(null);
  const repsInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const { isKeyboardOpen } = useVisualViewportKeyboard();

  const resolveOfflineUserId = (sessionData?: WorkoutSession | null): string => {
    if (user?.id) return user.id;
    const rawUser = (sessionData as unknown as { user?: string | { _id?: string; id?: string } })?.user;
    if (typeof rawUser === "string" && rawUser) return rawUser;
    if (rawUser && typeof rawUser === "object") {
      return rawUser._id || rawUser.id || "";
    }
    return "";
  };

  const { data: session, isLoading, isError, error: loadError, refetch } = useQuery({
    queryKey: ["workoutSession", id],
    queryFn: () => getWorkoutSession(id!),
    enabled: !!id,
  });

  const localSession =
    editedSession && (!session || editedSession.id === session.id)
      ? editedSession
      : (session ?? null);

  const isWorkoutActive = Boolean(
    localSession && localSession.status !== "completed" && localSession.exercises.length > 0
  );

  const restTimer = useRestTimer({
    sessionId: id ?? "",
    defaultSeconds: 90,
    autoStartTrigger: timerTrigger,
  });

  useKeepAwake(isWorkoutActive);

  useBackOverlay(
    pendingConfirmation !== null,
    () => setPendingConfirmation(null),
    { id: "workout-set-confirmation-dialog" }
  );

  useBackOverlay(
    showLeaveConfirm,
    () => setShowLeaveConfirm(false),
    { id: "workout-leave-confirmation-dialog" }
  );

  useEffect(() => {
    if (!isWorkoutActive) return;
    return backButtonCoordinator.registerProtectedRoute({
      id: `active-workout-${id ?? "unknown"}`,
      onBack: () => {
        setShowLeaveConfirm(true);
        return true;
      },
    });
  }, [isWorkoutActive, id]);

  useEffect(() => {
    localSessionRef.current = localSession;
  }, [localSession]);

  useEffect(() => {
    if (typeof document === "undefined") return;
    const root = document.documentElement;
    const prevTop = root.style.scrollPaddingTop;
    const prevBottom = root.style.scrollPaddingBottom;
    root.style.scrollPaddingTop = "6.5rem";
    root.style.scrollPaddingBottom = isKeyboardOpen ? "2rem" : "7rem";
    return () => {
      root.style.scrollPaddingTop = prevTop;
      root.style.scrollPaddingBottom = prevBottom;
    };
  }, [isKeyboardOpen]);

  useEffect(() => {
    if (prevSessionIdRef.current !== id) {
      prevSessionIdRef.current = id;
      lastCompletedRef.current = null;
      confirmedAnomalySignaturesRef.current = {};
      modifiedSetKeysRef.current = new Set();
    }
  }, [id]);

  const updateMutation = useMutation({
    mutationFn: async (data: WorkoutSession) => {
      if (!navigator.onLine) {
        throw new Error("offline");
      }
      return updateWorkoutSession(data.id, { exercises: data.exercises, expectedUpdatedAt: data.updatedAt });
    },
    onSuccess: (data, variables) => {
      queryClient.setQueryData(["workoutSession", id], data);
      const savedExercises = data?.exercises ?? variables?.exercises;
      if (savedExercises) {
        lastSavedExercisesRef.current = {
          sessionId: data?.id ?? variables.id,
          json: JSON.stringify(savedExercises),
        };
      }
      setEditedSession((prev) => {
        const base = prev ?? localSessionRef.current;
        const next = base && data?.updatedAt ? { ...base, updatedAt: data.updatedAt } : base;
        localSessionRef.current = next;
        return next;
      });
    },
    onError: async (err: unknown, data: WorkoutSession) => {
      const isNetworkError = isOfflineOrTransientNetworkError(err);
      const offlineUserId = resolveOfflineUserId(data);
      if (isNetworkError && offlineUserId) {
        toast.success("Saved offline", { id: "offline-save", duration: 2000 });
        const { enqueueUpdateMutation } = await import("../../lib/syncQueue");
        await enqueueUpdateMutation(offlineUserId, data.id, { exercises: data.exercises }, data.updatedAt);
      } else {
        toast.error(getErrorMessage(err), { id: "failed-save-workout" });
      }
    },
  });

  const completeMutation = useMutation({
    mutationFn: async () => {
      if (!navigator.onLine) throw new Error("offline");
      const latest = localSessionRef.current ?? localSession;
      return completeWorkoutSession(id!, undefined, latest?.updatedAt);
    },
    onSuccess: (data) => {
      if (id) {
        void clearRestTimerForSession(id);
      }
      queryClient.invalidateQueries({ queryKey: ["workoutSessions"] });
      queryClient.invalidateQueries({ queryKey: ["activeWorkout"] });
      queryClient.invalidateQueries({ queryKey: ["workoutSession", id] });
      queryClient.invalidateQueries({ queryKey: ["analytics"] });
      queryClient.invalidateQueries({ queryKey: ["programs"] });

      if (data.newPersonalRecords && data.newPersonalRecords.length > 0) {
        data.newPersonalRecords.forEach((pr) => {
          const prType = pr.type === "weight" ? "Weight" : pr.type === "reps" ? "Reps" : "Volume";
          const unit = pr.type === "weight" || pr.type === "volume" ? "kg" : "reps";
          toast.success(
            <div>
              <p className="font-bold text-lg">🏆 NEW PERSONAL RECORD</p>
              <p className="font-medium mt-1">{pr.exerciseName}</p>
              <p className="text-sm mt-1">{prType}: {pr.value} {unit}</p>
              <p className="text-xs opacity-80">Previous best: {pr.previousValue} {unit}</p>
            </div>,
            { duration: 6000 }
          );
        });
      } else {
        toast.success("Workout completed successfully!");
      }

      navigate("/workouts/history");
    },
    onError: async (err: unknown) => {
      const status = getHttpErrorStatus(err);
      const isNetworkError = isOfflineOrTransientNetworkError(err);
      const latestSession = localSessionRef.current ?? localSession;
      const offlineUserId = resolveOfflineUserId(latestSession);

      if (isNetworkError && latestSession && offlineUserId) {
        toast.success("Unable to reach server. Your workout is saved locally and will sync.", { duration: 3000 });
        if (id) {
          void clearRestTimerForSession(id);
        }
        const { enqueueCompleteMutation } = await import("../../lib/syncQueue");
        await enqueueCompleteMutation(offlineUserId, id!, latestSession.updatedAt);
        navigate("/workouts/history");
      } else if (status === 409) {
        toast.error("Workout changed elsewhere. Please review and try again.", { duration: 4000 });
      } else {
        toast.error(getErrorMessage(err));
      }
    },
  });

  if (isLoading || (!isError && !localSession)) {
    return (
      <div className="min-h-dvh-safe bg-[#F7F8FA] flex items-center justify-center">
        <Loader />
      </div>
    );
  }

  if (isError || !localSession) {
    return (
      <div className="min-h-dvh-safe bg-[#F7F8FA] p-6 flex flex-col items-center justify-center text-center gap-4">
        <p className="text-red-600 font-semibold">{getErrorMessage(loadError)}</p>
        <button
          type="button"
          onClick={() => void refetch()}
          className="rounded-xl border border-[#E5E7EB] bg-white px-5 py-2.5 text-sm font-bold text-[#111827] hover:bg-[#F1F3F5] min-h-[44px]"
        >
          Try Again
        </button>
      </div>
    );
  }

  if (localSession.exercises.length === 0) {
    return (
      <div className="min-h-dvh-safe bg-[#F7F8FA] p-6 flex flex-col items-center justify-center text-center gap-4">
        <p className="text-[#4B5563] font-medium">This workout session has no exercises.</p>
        <button
          type="button"
          onClick={() => navigate("/workouts")}
          className="rounded-xl bg-cyan-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-cyan-700 min-h-[44px]"
        >
          Back to Workouts
        </button>
      </div>
    );
  }

  const getLatestSession = (): WorkoutSession => {
    const refSession = localSessionRef.current;
    if (refSession && refSession.id === localSession.id) {
      return refSession;
    }
    return localSession;
  };

  const cloneWithUpdatedExerciseSets = (
    base: WorkoutSession,
    exerciseIndex: number,
    updater: (sets: SessionSet[], ex: WorkoutSession["exercises"][number]) => SessionSet[],
    markStarted: boolean = false
  ): WorkoutSession => {
    const exercises = base.exercises.map((ex, idx) => {
      if (idx !== exerciseIndex) return ex;
      const baseSets = getExerciseSets(ex);
      return {
        ...ex,
        sets: updater(baseSets, ex),
      };
    });
    const updated = { ...base, exercises };
    return markStarted ? ensureExerciseExecutionOrder(updated, exerciseIndex) : updated;
  };

  const commitLocalSession = (updater: (prev: WorkoutSession) => WorkoutSession): WorkoutSession => {
    const next = updater(getLatestSession());
    localSessionRef.current = next;
    setEditedSession(next);
    return next;
  };

  const commitValidatedDrafts = (validatedSession: WorkoutSession): void => {
    const remainingDrafts = getNormalizedValidDrafts(validatedSession, repsDraftsRef.current);
    repsDraftsRef.current = remainingDrafts;
    setRepsDrafts(remainingDrafts);

    const remainingRirDrafts = getNormalizedValidRirDrafts(validatedSession, rirDraftsRef.current);
    rirDraftsRef.current = remainingRirDrafts;
    setRirDrafts(remainingRirDrafts);

    localSessionRef.current = validatedSession;
    setEditedSession(validatedSession);
  };

  const validateAllSetDrafts = (
    baseSession: WorkoutSession,
    target?: { exerciseIndex: number; setIdx: number }
  ) => {
    const repsCheck = validateSessionRepsDrafts(baseSession, repsDraftsRef.current, target);
    if (!repsCheck.valid) return repsCheck;
    return validateSessionRirDrafts(repsCheck.session, rirDraftsRef.current, target);
  };

  const scrollToExerciseCard = (exerciseIndex: number) => {
    if (typeof document === "undefined") return;
    const card = document.getElementById(`exercise-card-${exerciseIndex}`);
    card?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  };

  const markSetModified = (sessionId: string, exerciseIndex: number, setNumber: number) => {
    modifiedSetKeysRef.current.add(getRepsDraftKey(sessionId, exerciseIndex, setNumber));
  };

  const handleProgressionLoaded = (exerciseIndex: number, response: ProgressionResponse) => {
    const currentSession = localSessionRef.current ?? localSession;
    if (!currentSession || !response.latestPerformance?.sets?.length) return;
    const exercise = currentSession.exercises[exerciseIndex];
    if (!exercise) return;
    if (!exercisesMatch(exercise, { exerciseName: response.exerciseName })) return;

    const fallbackKey = `${currentSession.id}:${exerciseIndex}`;
    const incoming = response.latestPerformance;
    setFallbackLatestByKey((prev) => {
      const existing = prev[fallbackKey];
      if (
        existing &&
        JSON.stringify(existing.sets ?? []) === JSON.stringify(incoming.sets ?? [])
      ) {
        return prev;
      }
      return { ...prev, [fallbackKey]: incoming };
    });
  };

  const handlePrefillPrevious = (exerciseIndex: number) => {
    const currentSession = getLatestSession();
    const fallbackLatest = fallbackLatestByKey[`${currentSession.id}:${exerciseIndex}`] ?? null;
    const result = computePrefillFromPrevious(currentSession, exerciseIndex, {
      fallbackLatestPerformance: fallbackLatest,
      modifiedSetKeys: modifiedSetKeysRef.current,
      repsDrafts: repsDraftsRef.current,
      rirDrafts: rirDraftsRef.current,
    });

    if (result.totalPreviousSets === 0) {
      return;
    }

    if (result.appliedCount === 0) {
      toast("Manual or completed values kept — no sets to prefill.", { id: "prefill-skipped" });
      return;
    }

    commitLocalSession(() => result.session);

    const setWord = result.appliedCount === 1 ? "set" : "sets";
    if (result.skippedCount > 0) {
      toast.success(
        `Prefilled ${result.appliedCount} ${setWord} (kept ${result.skippedCount} edited)`,
        { id: `prefill-${exerciseIndex}`, duration: 2500 }
      );
    } else if (result.appliedCount < result.totalCurrentSets) {
      toast.success(
        `Prefilled ${result.appliedCount} of ${result.totalCurrentSets} sets from previous session`,
        { id: `prefill-${exerciseIndex}`, duration: 2500 }
      );
    } else {
      toast.success(`Prefilled ${result.appliedCount} ${setWord} from previous session`, {
        id: `prefill-${exerciseIndex}`,
        duration: 2500,
      });
    }
  };

  const handleCopyPreviousSet = (exerciseIndex: number, targetSetIdx: number) => {
    const currentSession = getLatestSession();
    const result = copyPreviousSetValues(
      currentSession,
      exerciseIndex,
      targetSetIdx,
      repsDraftsRef.current
    );

    if (!result.copied) {
      if (result.reason === "invalid_source") {
        toast.error(`Enter valid reps for Set ${targetSetIdx} before copying.`, {
          id: "copy-invalid-source",
        });
      }
      return;
    }

    const targetSet = result.session.exercises[exerciseIndex]?.sets[targetSetIdx];
    if (targetSet) {
      const targetKey = getRepsDraftKey(currentSession.id, exerciseIndex, targetSet.setNumber);
      if (Object.prototype.hasOwnProperty.call(repsDraftsRef.current, targetKey)) {
        const nextDrafts = { ...repsDraftsRef.current };
        delete nextDrafts[targetKey];
        repsDraftsRef.current = nextDrafts;
        setRepsDrafts(nextDrafts);
      }
      markSetModified(currentSession.id, exerciseIndex, targetSet.setNumber);
    }

    commitLocalSession(() => result.session);
  };

  const handleUpdateSet = (
    exerciseIndex: number,
    setIdx: number,
    field: keyof SessionSet,
    value: number | boolean
  ) => {
    let finalValue = value;
    if (typeof value === "number") {
      if (field === "weight") {
        finalValue = Math.max(0, Number.isFinite(value) ? value : 0);
      } else if (field === "reps") {
        finalValue = Math.max(1, Number.isFinite(value) ? Math.trunc(value) : 1);
      }
    }

    const currentSession = getLatestSession();
    const targetExercise = currentSession.exercises[exerciseIndex];
    const targetSetNumber = targetExercise
      ? getExerciseSets(targetExercise)[setIdx]?.setNumber ?? setIdx + 1
      : setIdx + 1;
    markSetModified(currentSession.id, exerciseIndex, targetSetNumber);

    commitLocalSession((prev) =>
      cloneWithUpdatedExerciseSets(
        prev,
        exerciseIndex,
        (sets) => sets.map((s, idx) => (idx === setIdx ? { ...s, [field]: finalValue } : s)),
        true
      )
    );
  };

  const handleRepsDraftChange = (
    exerciseIndex: number,
    setNumber: number,
    setIdx: number,
    rawValue: string
  ) => {
    if (!isAllowedRepsInput(rawValue)) return;

    const currentSession = getLatestSession();
    markSetModified(currentSession.id, exerciseIndex, setNumber);
    const draftKey = getRepsDraftKey(currentSession.id, exerciseIndex, setNumber);
    const nextDrafts = { ...repsDraftsRef.current, [draftKey]: rawValue };
    repsDraftsRef.current = nextDrafts;
    setRepsDrafts(nextDrafts);

    const parsed = parseValidRepsDraft(rawValue);
    if (parsed !== null) {
      commitLocalSession((prev) =>
        cloneWithUpdatedExerciseSets(
          prev,
          exerciseIndex,
          (sets) => sets.map((s, idx) => (idx === setIdx ? { ...s, reps: parsed } : s)),
          true
        )
      );
    }
  };

  const handleRepsDraftBlur = (exerciseIndex: number, setNumber: number) => {
    const currentSession = getLatestSession();
    const draftKey = getRepsDraftKey(currentSession.id, exerciseIndex, setNumber);
    if (!Object.prototype.hasOwnProperty.call(repsDraftsRef.current, draftKey)) {
      return;
    }

    const parsed = parseValidRepsDraft(repsDraftsRef.current[draftKey]);
    if (parsed === null) {
      // Preserve invalid/empty drafts so blur never silently reverts or allows invalid saves.
      return;
    }

    const nextDrafts = { ...repsDraftsRef.current };
    delete nextDrafts[draftKey];
    repsDraftsRef.current = nextDrafts;
    setRepsDrafts(nextDrafts);
  };

  const handleClearRepsDraft = (
    exerciseIndex: number,
    setNumber: number,
    setIdx: number
  ) => {
    const currentSession = getLatestSession();
    const targetSet = currentSession.exercises[exerciseIndex]?.sets[setIdx];
    if (targetSet?.completed) {
      return;
    }

    handleRepsDraftChange(exerciseIndex, setNumber, setIdx, "");

    const draftKey = getRepsDraftKey(currentSession.id, exerciseIndex, setNumber);
    const inputEl = repsInputRefs.current[draftKey];
    if (inputEl && typeof document !== "undefined" && document.activeElement !== inputEl) {
      inputEl.focus({ preventScroll: true });
    }
  };

  const handleRirDraftChange = (
    exerciseIndex: number,
    setNumber: number,
    setIdx: number,
    rawValue: string
  ) => {
    if (!isAllowedRirInput(rawValue)) return;

    const currentSession = getLatestSession();
    const draftKey = getRepsDraftKey(currentSession.id, exerciseIndex, setNumber);
    const nextDrafts = { ...rirDraftsRef.current, [draftKey]: rawValue };
    rirDraftsRef.current = nextDrafts;
    setRirDrafts(nextDrafts);

    const parsed = parseOptionalRirDraft(rawValue);
    if (parsed.valid) {
      const existingRir = currentSession.exercises[exerciseIndex]?.sets[setIdx]?.rir;
      const isMeaningfulEdit = parsed.rir !== undefined || existingRir !== undefined;
      if (isMeaningfulEdit) {
        markSetModified(currentSession.id, exerciseIndex, setNumber);
      }
      commitLocalSession((prev) =>
        cloneWithUpdatedExerciseSets(
          prev,
          exerciseIndex,
          (sets) =>
            sets.map((s, idx) => {
              if (idx !== setIdx) return s;
              if (parsed.rir === undefined) {
                const nextSet = { ...s };
                delete nextSet.rir;
                return nextSet;
              }
              return { ...s, rir: parsed.rir };
            }),
          isMeaningfulEdit
        )
      );
    }
  };

  const handleRirDraftBlur = (exerciseIndex: number, setNumber: number) => {
    const currentSession = getLatestSession();
    const draftKey = getRepsDraftKey(currentSession.id, exerciseIndex, setNumber);
    if (!Object.prototype.hasOwnProperty.call(rirDraftsRef.current, draftKey)) {
      return;
    }

    const parsed = parseOptionalRirDraft(rirDraftsRef.current[draftKey]);
    if (!parsed.valid) {
      return;
    }

    const nextDrafts = { ...rirDraftsRef.current };
    delete nextDrafts[draftKey];
    rirDraftsRef.current = nextDrafts;
    setRirDrafts(nextDrafts);
  };

  const toggleRirControl = (exerciseIndex: number, setNumber: number) => {
    const currentSession = getLatestSession();
    const draftKey = getRepsDraftKey(currentSession.id, exerciseIndex, setNumber);
    setExpandedRirKeys((prev) => ({ ...prev, [draftKey]: !prev[draftKey] }));
  };

  const executeSetCompletion = (
    validatedSession: WorkoutSession,
    exerciseIndex: number,
    setIdx: number,
    isNowCompleted: boolean
  ) => {
    isTogglingRef.current = true;
    commitValidatedDrafts(validatedSession);

    const targetExercise = validatedSession.exercises[exerciseIndex];
    const targetSetNumber = targetExercise
      ? getExerciseSets(targetExercise)[setIdx]?.setNumber ?? setIdx + 1
      : setIdx + 1;
    markSetModified(validatedSession.id, exerciseIndex, targetSetNumber);

    if (isNowCompleted) {
      lastCompletedRef.current = { exerciseIndex, atMs: getCurrentTimestampMs() };
    }

    const newSession = cloneWithUpdatedExerciseSets(
      validatedSession,
      exerciseIndex,
      (sets) => sets.map((s, idx) => (idx === setIdx ? { ...s, completed: isNowCompleted } : s)),
      true
    );

    localSessionRef.current = newSession;
    setEditedSession(newSession);
    setUpdatingSetKey(getSetActionKey(exerciseIndex, setIdx));

    if (isNowCompleted) {
      setTimerTrigger((prev) => prev + 1);
    }

    updateMutation.mutate(newSession, {
      onSettled: () => {
        setUpdatingSetKey(null);
        isTogglingRef.current = false;
      },
    });
  };

  const handleToggleComplete = (exerciseIndex: number, setIdx: number) => {
    if (updateMutation.isPending || isTogglingRef.current || pendingConfirmation !== null) return;
    const currentSession = getLatestSession();
    const validation = validateAllSetDrafts(currentSession, { exerciseIndex, setIdx });
    if (!validation.valid) {
      toast.error(validation.error, { id: "invalid-reps-draft" });
      return;
    }

    const targetExercise = validation.session.exercises[exerciseIndex];
    if (!targetExercise) return;
    const currentSets = getExerciseSets(targetExercise);
    const targetSet = currentSets[setIdx];
    if (!targetSet) return;
    const isNowCompleted = !targetSet.completed;

    if (!isNowCompleted) {
      executeSetCompletion(validation.session, exerciseIndex, setIdx, false);
      return;
    }

    const confirmKey = getRepsDraftKey(validation.session.id, exerciseIndex, targetSet.setNumber);
    const anomaly = detectSetPerformanceAnomalies(targetExercise, targetSet, currentSets.length);
    if (anomaly.isAnomalous && confirmedAnomalySignaturesRef.current[confirmKey] !== anomaly.signature) {
      setPendingConfirmation({
        kind: "anomaly",
        exerciseIndex,
        setIdx,
        setNumber: targetSet.setNumber,
        reasons: anomaly.reasons,
        signature: anomaly.signature,
        validatedSession: validation.session,
      });
      return;
    }

    const lastForExercise =
      lastCompletedRef.current?.exerciseIndex === exerciseIndex
        ? lastCompletedRef.current.atMs
        : null;
    if (isRapidSetCompletion(lastForExercise, getCurrentTimestampMs())) {
      setPendingConfirmation({
        kind: "rapid",
        exerciseIndex,
        setIdx,
        setNumber: targetSet.setNumber,
        validatedSession: validation.session,
      });
      return;
    }

    executeSetCompletion(validation.session, exerciseIndex, setIdx, true);
  };

  const handleConfirmPendingSet = () => {
    if (!pendingConfirmation || updateMutation.isPending || isTogglingRef.current) return;
    const pending = pendingConfirmation;

    if (pending.kind === "anomaly") {
      if (pending.signature) {
        const confirmKey = getRepsDraftKey(
          pending.validatedSession.id,
          pending.exerciseIndex,
          pending.setNumber
        );
        confirmedAnomalySignaturesRef.current[confirmKey] = pending.signature;
      }
      const lastForExercise =
        lastCompletedRef.current?.exerciseIndex === pending.exerciseIndex
          ? lastCompletedRef.current.atMs
          : null;
      if (isRapidSetCompletion(lastForExercise, getCurrentTimestampMs())) {
        setPendingConfirmation({
          kind: "rapid",
          exerciseIndex: pending.exerciseIndex,
          setIdx: pending.setIdx,
          setNumber: pending.setNumber,
          validatedSession: pending.validatedSession,
        });
        return;
      }
    }

    setPendingConfirmation(null);
    executeSetCompletion(pending.validatedSession, pending.exerciseIndex, pending.setIdx, true);
  };

  const handleDismissPendingSet = () => {
    setPendingConfirmation(null);
  };

  const handleAddSet = (exerciseIndex: number) => {
    commitLocalSession((prev) =>
      cloneWithUpdatedExerciseSets(
        prev,
        exerciseIndex,
        (sets, ex) => {
          const lastSet = sets[sets.length - 1];
          return [
            ...sets,
            {
              setNumber: sets.length + 1,
              weight: lastSet ? lastSet.weight : ex.plannedWeight || 0,
              reps: lastSet ? lastSet.reps : ex.plannedReps,
              completed: false,
            },
          ];
        },
        true
      )
    );
  };

  const handleSaveSession = () => {
    const currentSession = getLatestSession();
    const validation = validateAllSetDrafts(currentSession);
    if (!validation.valid) {
      toast.error(validation.error, { id: "invalid-reps-draft" });
      return;
    }

    commitValidatedDrafts(validation.session);
    updateMutation.mutate(validation.session);
  };

  const handleFinishWorkout = async () => {
    const currentSession = getLatestSession();
    const validation = validateAllSetDrafts(currentSession);
    if (!validation.valid) {
      toast.error(validation.error, { id: "invalid-reps-draft" });
      return;
    }

    if (!window.confirm("Are you sure you want to finish this workout?")) {
      return;
    }

    commitValidatedDrafts(validation.session);

    const baselineExercisesJson =
      lastSavedExercisesRef.current?.sessionId === validation.session.id
        ? lastSavedExercisesRef.current.json
        : session?.id === validation.session.id
          ? JSON.stringify(session.exercises)
          : null;
    const hasUnsavedChanges =
      baselineExercisesJson !== null &&
      JSON.stringify(validation.session.exercises) !== baselineExercisesJson;

    if (hasUnsavedChanges) {
      try {
        const saved = await updateMutation.mutateAsync(validation.session);
        if (saved?.updatedAt && localSessionRef.current) {
          localSessionRef.current = {
            ...localSessionRef.current,
            updatedAt: saved.updatedAt,
          };
        }
      } catch (err: unknown) {
        if (!isOfflineOrTransientNetworkError(err)) {
          return;
        }
      }
    }

    completeMutation.mutate();
  };

  const totalSets = localSession.exercises.reduce(
    (acc, ex) => acc + ex.sets.filter((s) => s.completed).length,
    0
  );
  const totalVolume = localSession.exercises.reduce(
    (acc, ex) =>
      acc +
      ex.sets
        .filter((s) => s.completed)
        .reduce((sum, s) => sum + s.weight * s.reps, 0),
    0
  );
  const completedExercisesCount = localSession.exercises.filter(
    (ex) => getExerciseStatus(ex) === "completed"
  ).length;
  const pendingExerciseName = pendingConfirmation
    ? pendingConfirmation.validatedSession.exercises[pendingConfirmation.exerciseIndex]?.exerciseName ?? "Exercise"
    : "";

  return (
    <div className={`min-h-dvh-safe bg-[#F7F8FA] text-[#111827] ${isKeyboardOpen ? "pb-8" : "pb-[calc(9.5rem+env(safe-area-inset-bottom,0px))] md:pb-[calc(7.5rem+env(safe-area-inset-bottom,0px))]"} font-sans`}>
      <header className="bg-[#FFFFFF] border-b border-[#E5E7EB] px-3 sm:px-4 py-2.5 sm:py-3 pt-[calc(env(safe-area-inset-top,0px)+0.625rem)] sticky top-0 z-50 flex flex-wrap items-center justify-between gap-2 shadow-sm">
        <button
          type="button"
          onClick={() => {
            if (isWorkoutActive) {
              setShowLeaveConfirm(true);
            } else if ((getHistoryIndex() ?? 0) > 0) {
              navigate(-1);
            } else {
              navigate("/workouts");
            }
          }}
          aria-label="Go back"
          className="text-[#6B7280] min-h-[44px] min-w-[44px] flex items-center justify-center p-2 hover:bg-[#F7F8FA] rounded-full transition shrink-0"
        >
          <ChevronLeft size={24} />
        </button>
        <div className="flex-1 min-w-0 text-center px-1">
          <h1 className="text-sm sm:text-base font-bold text-[#111827] leading-tight break-words [overflow-wrap:anywhere]">
            {typeof localSession.workout === "object" ? localSession.workout.name : "Workout Session"}
          </h1>
          <p className="text-xs text-[#6B7280] font-medium mt-0.5 flex flex-wrap items-center justify-center gap-1.5">
            <Clock size={12} className="text-cyan-600 shrink-0" />
            <span className="font-bold tabular-nums"><WorkoutTimer startedAt={localSession.startedAt} /></span>
          </p>
        </div>
        <div className="min-w-[48px] flex justify-end shrink-0">
          {updateMutation.isPending ? (
            <Loader2 size={18} className="animate-spin text-cyan-600 mr-2" />
          ) : (
            <button
              type="button"
              onClick={handleSaveSession}
              className="text-cyan-600 text-sm font-bold min-h-[44px] min-w-[44px] px-2 flex items-center justify-center transition hover:opacity-80"
              disabled={updateMutation.isPending}
            >
              Save
            </button>
          )}
        </div>
      </header>

      {/* Mobile Summary */}
      <div className="md:hidden grid grid-cols-2 divide-x divide-[#E5E7EB] bg-[#FFFFFF] border-b border-[#E5E7EB] px-3 py-3 shadow-sm">
        <div className="text-center min-w-0 px-2">
          <p className="text-[10px] font-bold text-[#6B7280] uppercase tracking-wider break-words">Volume</p>
          <p className="text-sm font-bold text-[#111827] mt-0.5 break-words">{totalVolume} kg</p>
        </div>
        <div className="text-center min-w-0 px-2">
          <p className="text-[10px] font-bold text-[#6B7280] uppercase tracking-wider break-words">Sets</p>
          <p className="text-sm font-bold text-[#111827] mt-0.5 break-words">{totalSets}</p>
        </div>
      </div>

      <div className="mx-auto max-w-5xl md:px-6 pt-4 md:pt-6 space-y-6">
        {syncState.conflict && (
          <div className="mx-3 sm:mx-4 md:mx-0 rounded-2xl border border-red-200 bg-red-50 p-4 sm:p-5 shadow-sm">
            <div className="flex items-start gap-3 sm:gap-4 min-w-0">
              <AlertTriangle className="mt-0.5 text-red-500 shrink-0" size={20} />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-red-800 break-words">Sync Conflict</p>
                <p className="mt-1 text-xs text-red-600 font-medium leading-relaxed break-words">
                  This workout was modified on another device. Your local changes are preserved but cannot be synced safely.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    if (window.confirm("This will discard any offline changes you made to this session. Continue?")) {
                      discardLocal(id!);
                    }
                  }}
                  className="mt-3 min-h-[44px] rounded-lg bg-red-100 px-4 py-2 text-xs font-bold text-red-700 hover:bg-red-200 transition text-left"
                >
                  Discard Local Changes
                </button>
              </div>
            </div>
          </div>
        )}

        {syncState.failed && !syncState.conflict && (
          <div className="mx-3 sm:mx-4 md:mx-0 rounded-2xl border border-amber-200 bg-amber-50 p-4 sm:p-5 shadow-sm flex items-start gap-3 sm:gap-4">
            <AlertTriangle className="mt-0.5 text-amber-500 shrink-0" size={20} />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-amber-800 break-words">Sync Pending</p>
              <p className="mt-1 text-xs text-amber-600 font-medium break-words">
                Some changes couldn't reach the server. They are saved locally and will retry.
              </p>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-12 md:gap-8 items-start px-3 sm:px-4 md:px-0">
          {/* MAIN FLEXIBLE WORKSPACE */}
          <div className="md:col-span-8 space-y-5 min-w-0">
            {/* Mobile Exercise Overview Navigation */}
            <nav
              aria-label="Workout exercises overview"
              className="md:hidden bg-[#FFFFFF] border border-[#E5E7EB] rounded-2xl p-3 sm:p-4 shadow-sm space-y-2.5 min-w-0"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-[#6B7280] uppercase tracking-wider break-words">
                  Exercises Overview
                </span>
                <span className="text-xs font-bold text-[#111827] tabular-nums">
                  {completedExercisesCount} / {localSession.exercises.length} Done
                </span>
              </div>
              <div className="flex flex-wrap gap-2 min-w-0">
                {localSession.exercises.map((ex, idx) => {
                  const status = getExerciseStatus(ex);
                  const performed = hasValidExecutionOrder(ex) ? ex.executionOrder : null;
                  return (
                    <button
                      key={`mobile-overview-${idx}`}
                      type="button"
                      data-testid={`mobile-overview-nav-${idx}`}
                      data-exercise-status={status}
                      aria-label={`Jump to ${ex.exerciseName}`}
                      onClick={() => scrollToExerciseCard(idx)}
                      className={`inline-flex min-h-[44px] max-w-full flex-wrap items-center gap-1.5 rounded-xl border px-3 py-2 text-left text-xs font-bold transition ${OVERVIEW_ITEM_CLASSES[status]}`}
                    >
                      {status === "completed" && (
                        <Check size={14} className="text-emerald-600 shrink-0" aria-hidden="true" />
                      )}
                      <span className="tabular-nums opacity-75">#{idx + 1}</span>
                      <span className="min-w-0 break-words [overflow-wrap:anywhere]">
                        {ex.exerciseName}
                      </span>
                      {performed !== null && (
                        <span className="rounded-md bg-white/80 border border-current/15 px-1.5 py-0.5 text-[10px] font-bold tabular-nums">
                          #{performed} performed
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </nav>

            {/* Single shared Rest Timer */}
            <RestTimerCard timer={restTimer} />

            {/* All Exercises Rendered Vertically in Planned Order */}
            {localSession.exercises.map((exercise, exerciseIndex) => {
              const exerciseSets = getExerciseSets(exercise);
              const completedSetsCount = exerciseSets.filter((s) => s.completed).length;
              const status = getExerciseStatus(exercise);
              const statusLabel = getExerciseStatusLabel(status);
              const performedOrder = hasValidExecutionOrder(exercise)
                ? exercise.executionOrder
                : null;
              const fallbackLatest =
                fallbackLatestByKey[`${localSession.id}:${exerciseIndex}`] ?? null;
              const resolvedPreviousSets = getResolvedPreviousSets(exercise, fallbackLatest);
              const previousSessionSummary = formatPreviousSessionSummary(resolvedPreviousSets);
              const matchedPreviousSets = exerciseSets.filter((s) =>
                resolvedPreviousSets.some((prev) => prev.setNumber === s.setNumber)
              );
              const allMatchedSetsCompleted =
                matchedPreviousSets.length > 0 && matchedPreviousSets.every((s) => s.completed);
              const legacyPreviousSummary = getLegacyPreviousSummary(exercise);
              const headingId = `exercise-heading-${exerciseIndex}`;

              return (
                <section
                  key={`exercise-card-${exerciseIndex}`}
                  id={`exercise-card-${exerciseIndex}`}
                  data-testid={`exercise-card-${exerciseIndex}`}
                  data-exercise-status={status}
                  aria-labelledby={headingId}
                  className="scroll-mt-28 bg-[#FFFFFF] border border-[#E5E7EB] rounded-2xl shadow-sm overflow-hidden min-w-0"
                >
                  {/* Exercise Header */}
                  <div className="px-3 sm:px-4 py-3 bg-[#111827] text-white space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
                      <p
                        data-testid={`exercise-order-${exerciseIndex}`}
                        className="text-[11px] font-bold text-cyan-300 uppercase tracking-wider break-words min-w-0"
                      >
                        Planned #{exerciseIndex + 1}
                        {performedOrder !== null ? ` · Performed #${performedOrder}` : ""}
                      </p>
                      <span
                        data-testid={`exercise-status-${exerciseIndex}`}
                        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider shrink-0 ${STATUS_BADGE_CLASSES[status]}`}
                      >
                        {status === "completed" && (
                          <CheckCircle size={12} aria-hidden="true" className="shrink-0" />
                        )}
                        {statusLabel}
                      </span>
                    </div>
                    <h2
                      id={headingId}
                      className="text-base sm:text-lg font-bold break-words [overflow-wrap:anywhere] leading-snug"
                    >
                      {exercise.exerciseName}
                    </h2>
                    <p className="text-xs font-medium text-gray-300 tabular-nums break-words">
                      {completedSetsCount} / {exerciseSets.length} sets completed
                    </p>
                  </div>

                  {/* Deterministic Today's Progression Target */}
                  <ProgressionTargetPreview
                    exerciseName={exercise.exerciseName}
                    plannedSets={exercise.plannedSets}
                    plannedReps={exercise.plannedReps}
                    variant="embedded"
                    onDataLoaded={(response) => handleProgressionLoaded(exerciseIndex, response)}
                  />

                  {/* Previous Completed Session Performance & One-Tap Prefill */}
                  {resolvedPreviousSets.length > 0 && (
                    <div
                      data-testid={`previous-session-bar-${exerciseIndex}`}
                      className="px-3 sm:px-4 py-2.5 bg-[#F7F8FA] border-b border-[#E5E7EB] flex flex-wrap items-center justify-between gap-2.5 min-w-0"
                    >
                      <div className="flex items-start gap-2 min-w-0 flex-1">
                        <History size={15} className="text-[#6B7280] shrink-0 mt-0.5" aria-hidden="true" />
                        <div className="min-w-0 flex-1">
                          <p className="text-[10px] font-bold uppercase tracking-wider text-[#6B7280]">
                            Previous session
                          </p>
                          <p
                            data-testid={`previous-session-summary-${exerciseIndex}`}
                            className="text-xs font-medium text-[#374151] break-words [overflow-wrap:anywhere] leading-snug"
                          >
                            {previousSessionSummary}
                          </p>
                          {resolvedPreviousSets.length !== exerciseSets.length && (
                            <p
                              data-testid={`previous-session-mismatch-${exerciseIndex}`}
                              className="text-[11px] font-medium text-[#6B7280] break-words leading-snug mt-0.5"
                            >
                              {matchedPreviousSets.length === 0
                                ? "No matching set positions."
                                : resolvedPreviousSets.length > exerciseSets.length
                                  ? `Matches ${matchedPreviousSets.length} of ${resolvedPreviousSets.length} previous sets.`
                                  : `Matches ${matchedPreviousSets.length} of ${exerciseSets.length} planned sets.`}
                            </p>
                          )}
                        </div>
                      </div>
                      {matchedPreviousSets.length > 0 && (
                        <button
                          type="button"
                          data-testid={`prefill-previous-${exerciseIndex}`}
                          disabled={allMatchedSetsCompleted}
                          aria-label={`Prefill ${exercise.exerciseName} sets from previous session`}
                          onClick={() => handlePrefillPrevious(exerciseIndex)}
                          className="min-h-[44px] shrink-0 rounded-xl border border-[#D1D5DB] bg-white px-3 py-1.5 text-xs font-bold text-[#111827] hover:bg-[#F1F3F5] active:bg-[#E5E7EB] transition disabled:opacity-45 disabled:cursor-not-allowed"
                        >
                          Use previous
                        </button>
                      )}
                    </div>
                  )}

                  {/* Legacy aggregate previous summary (only for older sessions without previousSets) */}
                  {resolvedPreviousSets.length === 0 && legacyPreviousSummary && (
                    <div className="px-3 sm:px-4 py-2.5 bg-cyan-50/70 border-b border-cyan-100 flex items-start gap-2.5">
                      <Trophy size={15} className="text-cyan-600 shrink-0 mt-0.5" aria-hidden="true" />
                      <p
                        data-testid="legacy-previous-summary"
                        data-exercise-index={exerciseIndex}
                        className="text-[11px] font-medium text-cyan-800 break-words leading-snug"
                      >
                        Last session total: {legacyPreviousSummary}
                      </p>
                    </div>
                  )}

                  {/* Set Tracking Interface */}
                  <div className="p-0 @container">
                    <div className="hidden @[34rem]:grid @[34rem]:grid-cols-[2.5rem_1fr_4.5rem_4.5rem_4.5rem] gap-1 px-4 py-3 text-[10px] font-bold text-[#6B7280] uppercase tracking-wider border-b border-[#E5E7EB] bg-[#F7F8FA]">
                      <div className="text-center">Set</div>
                      <div>Previous</div>
                      <div className="text-center">kg</div>
                      <div className="text-center">Reps</div>
                      <div className="text-center"><Check size={14} className="mx-auto" /></div>
                    </div>

                    <div className="flex flex-col divide-y divide-[#E5E7EB]">
                      {exerciseSets.map((set, idx) => {
                        const previousSnapshot = getPreviousSetSnapshot(
                          exercise,
                          set.setNumber,
                          fallbackLatest
                        );
                        const previousText = getPreviousSetDisplay(
                          exercise,
                          set.setNumber,
                          fallbackLatest
                        );
                        const previousRowSet = idx > 0 ? exerciseSets[idx - 1] : undefined;
                        const isCompleted = set.completed;
                        const draftKey = getRepsDraftKey(localSession.id, exerciseIndex, set.setNumber);
                        const setActionKey = getSetActionKey(exerciseIndex, idx);
                        const isSetSaving = updateMutation.isPending && updatingSetKey === setActionKey;
                        const repsValue = getDisplayedRepsValue(
                          localSession.id,
                          exerciseIndex,
                          set,
                          repsDrafts
                        );
                        const isRepsInvalid = isSetRepsDraftInvalid(
                          localSession.id,
                          exerciseIndex,
                          set.setNumber,
                          repsDrafts
                        );
                        const rirValue = getDisplayedRirValue(
                          localSession.id,
                          exerciseIndex,
                          set,
                          rirDrafts
                        );
                        const isRirInvalid = isSetRirDraftInvalid(
                          localSession.id,
                          exerciseIndex,
                          set.setNumber,
                          rirDrafts
                        );
                        const isRirExpanded = Boolean(expandedRirKeys[draftKey]);
                        const rirHelperId = `rir-helper-${exerciseIndex}-${set.setNumber}`;

                        return (
                          <div
                            key={`${exerciseIndex}-${set.setNumber}`}
                            className={`px-3 @[34rem]:px-4 py-3 @[34rem]:pt-2.5 @[34rem]:pb-2 transition-colors ${isCompleted ? "bg-emerald-50/50" : "bg-[#FFFFFF]"}`}
                          >
                            <div className="grid grid-cols-2 @[34rem]:grid-cols-[2.5rem_1fr_4.5rem_4.5rem_4.5rem] items-start @[34rem]:items-center gap-x-2.5 gap-y-2.5 @[34rem]:gap-1">
                              <div className="min-w-0 font-bold text-[#374151] @[34rem]:text-[#6B7280] text-sm flex items-center @[34rem]:justify-center gap-1 self-center">
                                <span aria-hidden="true" className="text-[11px] font-bold uppercase tracking-wider text-[#6B7280] @[34rem]:hidden">
                                  Set
                                </span>
                                <span>{set.setNumber}</span>
                              </div>
                              <div className="min-w-0 text-right @[34rem]:text-left @[34rem]:pr-1 self-center">
                                <span aria-hidden="true" className="block text-[10px] font-bold uppercase tracking-wider text-[#6B7280] @[34rem]:hidden">
                                  Previous
                                </span>
                                <div
                                  data-testid={`previous-set-${exerciseIndex}-${set.setNumber}`}
                                  className="text-xs font-medium text-[#6B7280] @[34rem]:text-[#9CA3AF] break-words [overflow-wrap:anywhere] leading-snug"
                                >
                                  {previousText}
                                </div>
                                {typeof previousSnapshot?.rir === "number" && (
                                  <div
                                    data-testid={`previous-rir-${exerciseIndex}-${set.setNumber}`}
                                    className="text-[10px] font-medium text-[#6B7280] break-words"
                                  >
                                    Prev RIR {previousSnapshot.rir}
                                  </div>
                                )}
                              </div>
                              <div className="relative min-w-0">
                                <span aria-hidden="true" className="block text-[10px] font-bold uppercase tracking-wider text-[#6B7280] mb-1 text-center @[34rem]:hidden">
                                  kg
                                </span>
                                <input
                                  data-testid={`weight-input-${exerciseIndex}-${set.setNumber}`}
                                  type="number"
                                  inputMode="decimal"
                                  min={0}
                                  step={0.5}
                                  value={set.weight}
                                  aria-label={`${exercise.exerciseName} set ${idx + 1} weight`}
                                  onChange={(e) => {
                                    e.target.value = e.target.value.replace(/^0+(?=\d)/, "");
                                    handleUpdateSet(exerciseIndex, idx, "weight", parseFloat(e.target.value) || 0);
                                  }}
                                  className={`w-full min-w-0 bg-[#F1F3F5] rounded-xl min-h-[44px] px-2 text-center text-base sm:text-sm font-bold text-[#111827] outline-none focus:ring-2 focus:ring-cyan-500 focus:bg-[#FFFFFF] transition ${isCompleted ? "opacity-50" : ""}`}
                                  disabled={isCompleted}
                                />
                              </div>
                              <div className="relative min-w-0">
                                <span aria-hidden="true" className="block text-[10px] font-bold uppercase tracking-wider text-[#6B7280] mb-1 text-center @[34rem]:hidden">
                                  Reps
                                </span>
                                <input
                                  ref={(el) => {
                                    repsInputRefs.current[draftKey] = el;
                                  }}
                                  data-testid={`reps-input-${exerciseIndex}-${set.setNumber}`}
                                  type="text"
                                  inputMode="numeric"
                                  pattern="[0-9]*"
                                  value={repsValue}
                                  aria-label={`${exercise.exerciseName} set ${idx + 1} reps`}
                                  aria-invalid={isRepsInvalid || undefined}
                                  onMouseDown={(e) => {
                                    if (typeof document !== "undefined" && document.activeElement !== e.currentTarget) {
                                      suppressMouseUpSelectRef.current = e.currentTarget;
                                    }
                                  }}
                                  onFocus={(e) => {
                                    e.currentTarget.select?.();
                                  }}
                                  onMouseUp={(e) => {
                                    if (suppressMouseUpSelectRef.current === e.currentTarget) {
                                      e.preventDefault();
                                      suppressMouseUpSelectRef.current = null;
                                    }
                                  }}
                                  onChange={(e) =>
                                    handleRepsDraftChange(exerciseIndex, set.setNumber, idx, e.target.value)
                                  }
                                  onBlur={() => {
                                    suppressMouseUpSelectRef.current = null;
                                    handleRepsDraftBlur(exerciseIndex, set.setNumber);
                                  }}
                                  className={`w-full min-w-0 rounded-xl min-h-[44px] px-2 text-center text-base sm:text-sm font-bold outline-none focus:ring-2 transition ${
                                    isRepsInvalid
                                      ? "bg-red-50 text-red-900 border border-red-400 focus:ring-red-500"
                                      : "bg-[#F1F3F5] text-[#111827] focus:ring-cyan-500 focus:bg-[#FFFFFF]"
                                  } ${isCompleted ? "opacity-50" : ""}`}
                                  disabled={isCompleted}
                                />
                              </div>
                              <div className="col-span-2 @[34rem]:col-span-1 flex justify-stretch @[34rem]:justify-center">
                                <button
                                  type="button"
                                  data-testid={`complete-set-${exerciseIndex}-${set.setNumber}`}
                                  onClick={() => handleToggleComplete(exerciseIndex, idx)}
                                  disabled={updateMutation.isPending || pendingConfirmation !== null}
                                  aria-label={`Mark ${exercise.exerciseName} set ${idx + 1} as ${isCompleted ? "incomplete" : "complete"}`}
                                  className={`flex w-full @[34rem]:w-[44px] min-h-[44px] min-w-[44px] items-center justify-center gap-2 rounded-xl px-3 py-2 @[34rem]:p-0 transition shadow-sm border ${isCompleted ? "bg-emerald-500 border-emerald-600 text-white" : "bg-[#F7F8FA] border-[#E5E7EB] text-[#374151] @[34rem]:text-[#9CA3AF] hover:bg-[#F1F3F5]"} ${isSetSaving ? "opacity-50 cursor-not-allowed" : ""}`}
                                >
                                  {isSetSaving ? (
                                    <Loader2 className="h-5 w-5 animate-spin shrink-0" />
                                  ) : isCompleted ? (
                                    <Check size={20} strokeWidth={3} className="shrink-0" />
                                  ) : (
                                    <div className="h-4 w-4 rounded-full border-2 border-[#9CA3AF] shrink-0" />
                                  )}
                                  <span aria-hidden="true" className="text-xs font-bold leading-tight text-center @[34rem]:hidden">
                                    {isCompleted ? `Set ${set.setNumber} completed` : `Complete set ${set.setNumber}`}
                                  </span>
                                </button>
                              </div>
                            </div>

                            <div className="pt-2.5 @[34rem]:pt-1.5 @[34rem]:pl-[2.75rem]">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <button
                                  type="button"
                                  onClick={() => toggleRirControl(exerciseIndex, set.setNumber)}
                                  aria-expanded={isRirExpanded}
                                  data-testid={`toggle-rir-${exerciseIndex}-${set.setNumber}`}
                                  className="inline-flex min-h-[44px] @[34rem]:min-h-[36px] flex-wrap items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-semibold text-[#6B7280] hover:bg-[#F1F3F5] hover:text-[#111827] transition text-left"
                                >
                                  <span>{typeof set.rir === "number" ? `RIR ${set.rir}` : "+ RIR (optional)"}</span>
                                  <span className="text-[10px] opacity-70">{isRirExpanded ? "Hide" : "Edit"}</span>
                                </button>

                                <div className="flex flex-wrap items-center gap-1.5">
                                  {previousRowSet && (
                                    <button
                                      type="button"
                                      data-testid={`copy-prev-set-${exerciseIndex}-${set.setNumber}`}
                                      aria-label={`Copy weight and reps from ${exercise.exerciseName} set ${previousRowSet.setNumber} to set ${set.setNumber}`}
                                      disabled={isCompleted}
                                      onClick={() => handleCopyPreviousSet(exerciseIndex, idx)}
                                      className="inline-flex min-h-[44px] @[34rem]:min-h-[36px] flex-wrap items-center justify-center gap-1 rounded-lg border border-[#E5E7EB] bg-[#F7F8FA] px-2.5 py-1.5 text-[11px] font-semibold text-[#374151] hover:bg-[#F1F3F5] hover:text-[#111827] active:bg-[#E5E7EB] transition disabled:opacity-40 disabled:cursor-not-allowed"
                                    >
                                      <Copy size={13} className="shrink-0" aria-hidden="true" />
                                      <span>Copy set {previousRowSet.setNumber}</span>
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    data-testid={`clear-reps-${exerciseIndex}-${set.setNumber}`}
                                    aria-label={`Clear reps for ${exercise.exerciseName} set ${idx + 1}`}
                                    disabled={isCompleted}
                                    onPointerDown={(e) => {
                                      e.preventDefault();
                                    }}
                                    onMouseDown={(e) => {
                                      e.preventDefault();
                                    }}
                                    onClick={() => handleClearRepsDraft(exerciseIndex, set.setNumber, idx)}
                                    className="inline-flex min-h-[44px] @[34rem]:min-h-[36px] flex-wrap items-center justify-center gap-1 rounded-lg border border-[#E5E7EB] bg-[#F7F8FA] px-2.5 py-1.5 text-[11px] font-semibold text-[#374151] hover:bg-[#F1F3F5] hover:text-[#111827] active:bg-[#E5E7EB] transition disabled:opacity-40 disabled:cursor-not-allowed"
                                  >
                                    <X size={13} className="shrink-0" aria-hidden="true" />
                                    <span>Clear set {idx + 1}</span>
                                  </button>
                                </div>
                              </div>

                              {isRirExpanded && (
                                <div
                                  data-testid={`rir-panel-${exerciseIndex}-${set.setNumber}`}
                                  className="mt-2 rounded-xl border border-[#E5E7EB] bg-[#F7F8FA] p-2.5 space-y-2"
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <label className="text-xs font-semibold text-[#374151] break-words">
                                      RIR (0–10, optional)
                                    </label>
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <input
                                        data-testid={`rir-input-${exerciseIndex}-${set.setNumber}`}
                                        type="text"
                                        inputMode="numeric"
                                        pattern="[0-9]*"
                                        placeholder="—"
                                        value={rirValue}
                                        aria-label={`${exercise.exerciseName} set ${idx + 1} RIR`}
                                        aria-describedby={rirHelperId}
                                        aria-invalid={isRirInvalid || undefined}
                                        onChange={(e) =>
                                          handleRirDraftChange(exerciseIndex, set.setNumber, idx, e.target.value)
                                        }
                                        onBlur={() => handleRirDraftBlur(exerciseIndex, set.setNumber)}
                                        disabled={isCompleted}
                                        className={`w-16 min-h-[44px] @[34rem]:min-h-[36px] rounded-lg text-center text-sm font-bold outline-none focus:ring-2 transition ${
                                          isRirInvalid
                                            ? "bg-red-50 text-red-900 border border-red-400 focus:ring-red-500"
                                            : "bg-white text-[#111827] border border-[#E5E7EB] focus:ring-cyan-500"
                                        } ${isCompleted ? "opacity-50" : ""}`}
                                      />
                                      {!isCompleted && rirValue !== "" && (
                                        <button
                                          type="button"
                                          onClick={() => handleRirDraftChange(exerciseIndex, set.setNumber, idx, "")}
                                          aria-label={`Clear ${exercise.exerciseName} set ${idx + 1} RIR`}
                                          className="min-h-[44px] @[34rem]:min-h-[36px] rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#6B7280] hover:bg-[#F1F3F5]"
                                        >
                                          Clear
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                  <p id={rirHelperId} className="text-[11px] text-[#6B7280] leading-snug break-words">
                                    Reps In Reserve (0 = no more reps possible, 1 = 1 left, 2 = 2 left, up to 10). Leave blank if not tracked.
                                  </p>
                                  {isRirInvalid && (
                                    <p className="text-[11px] font-semibold text-red-600 break-words">
                                      Enter a whole number from 0 to 10, or clear to omit.
                                    </p>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <div className="px-4 py-3.5 border-t border-[#E5E7EB] bg-[#FFFFFF]">
                      <button
                        type="button"
                        data-testid={`add-set-${exerciseIndex}`}
                        aria-label={`Add set to ${exercise.exerciseName}`}
                        onClick={() => handleAddSet(exerciseIndex)}
                        className="w-full min-h-[44px] rounded-xl border-2 border-dashed border-[#E5E7EB] bg-[#F7F8FA] py-2.5 text-sm font-bold text-[#6B7280] hover:bg-[#F1F3F5] hover:text-[#111827] hover:border-[#D1D5DB] transition"
                      >
                        + Add Set
                      </button>
                    </div>
                  </div>
                </section>
              );
            })}
          </div>

          {/* DESKTOP SIDEBAR OVERVIEW */}
          <aside
            aria-label="Workout overview navigation"
            className="hidden md:block md:col-span-4 space-y-6 sticky top-[88px] min-w-0"
          >
            <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-2xl shadow-sm overflow-hidden">
              <div className="px-5 py-4 border-b border-[#E5E7EB] bg-[#F7F8FA] flex justify-between items-center gap-2">
                <h3 className="text-xs font-bold text-[#6B7280] uppercase tracking-wider">
                  Workout Overview
                </h3>
                <span className="text-xs font-bold text-[#111827] tabular-nums">
                  {completedExercisesCount} / {localSession.exercises.length} Done
                </span>
              </div>

              <div className="px-5 py-4 flex gap-4 bg-[#FFFFFF] border-b border-[#E5E7EB]">
                <div className="flex-1 min-w-0">
                  <p className="text-[10px] font-bold text-[#6B7280] uppercase tracking-wider mb-1">Total Volume</p>
                  <p className="text-xl font-bold text-[#111827] tabular-nums">{totalVolume} kg</p>
                </div>
                <div className="w-px bg-[#E5E7EB]" />
                <div className="flex-1 min-w-0">
                  <p className="text-[10px] font-bold text-[#6B7280] uppercase tracking-wider mb-1">Completed Sets</p>
                  <p className="text-xl font-bold text-[#111827] tabular-nums">{totalSets}</p>
                </div>
              </div>

              <div className="divide-y divide-[#E5E7EB]">
                {localSession.exercises.map((ex, idx) => {
                  const sets = getExerciseSets(ex);
                  const exSetsCompleted = sets.filter((s) => s.completed).length;
                  const status = getExerciseStatus(ex);
                  const statusLabel = getExerciseStatusLabel(status);
                  const performedOrder = hasValidExecutionOrder(ex) ? ex.executionOrder : null;

                  return (
                    <button
                      key={`desktop-overview-${idx}`}
                      type="button"
                      data-testid={`overview-nav-${idx}`}
                      data-exercise-status={status}
                      aria-label={`Jump to ${ex.exerciseName}`}
                      onClick={() => scrollToExerciseCard(idx)}
                      className={`w-full min-h-[52px] flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 text-left transition ${
                        status === "completed"
                          ? "bg-emerald-50/60 hover:bg-emerald-50"
                          : status === "in_progress"
                            ? "bg-cyan-50/60 hover:bg-cyan-50"
                            : "hover:bg-[#F7F8FA]"
                      }`}
                    >
                      <div className="flex flex-col pr-2 min-w-0 flex-1">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[#6B7280] break-words">
                          Planned #{idx + 1}
                          {performedOrder !== null ? ` · Performed #${performedOrder}` : ""}
                        </span>
                        <span className="text-sm font-bold text-[#111827] break-words [overflow-wrap:anywhere] leading-snug mt-0.5">
                          {ex.exerciseName}
                        </span>
                        <span
                          className={`text-[11px] font-semibold mt-0.5 ${
                            status === "completed"
                              ? "text-emerald-700"
                              : status === "in_progress"
                                ? "text-cyan-700"
                                : "text-[#6B7280]"
                          }`}
                        >
                          {statusLabel}
                        </span>
                      </div>
                      <div className={`flex items-center justify-center border rounded-full min-h-[32px] px-3 shrink-0 ${OVERVIEW_PILL_CLASSES[status]}`}>
                        <span className="text-xs font-bold tabular-nums">
                          {exSetsCompleted} <span className="opacity-60">/ {sets.length}</span>
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </aside>
        </div>
      </div>

      {pendingConfirmation && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="set-confirmation-title"
          className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/50 p-4"
        >
          <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber-50 text-amber-600">
                <AlertTriangle size={20} />
              </div>
              <div className="min-w-0 flex-1">
                <h2
                  id="set-confirmation-title"
                  className="text-base font-bold text-[#111827]"
                >
                  {pendingConfirmation.kind === "anomaly"
                    ? "Unusual performance detected"
                    : "Rapid set logging check"}
                </h2>
                {pendingConfirmation.kind === "anomaly" ? (
                  <div className="mt-2 space-y-1.5 text-sm text-[#4B5563]">
                    <p className="break-words">
                      Please review {pendingExerciseName} — Set {pendingConfirmation.setNumber} before saving:
                    </p>
                    <ul className="list-disc pl-5 space-y-1 text-xs font-medium text-[#374151]">
                      {(pendingConfirmation.reasons ?? []).map((reason, reasonIdx) => (
                        <li key={reasonIdx}>{reason}</li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <p className="mt-2 text-sm text-[#4B5563] break-words">
                    You marked {pendingExerciseName} — Set {pendingConfirmation.setNumber} complete very quickly after the previous set. Did you finish it?
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={handleDismissPendingSet}
                className="min-h-[44px] rounded-xl border border-[#E5E7EB] bg-[#F7F8FA] px-4 py-2.5 text-sm font-bold text-[#374151] hover:bg-[#F1F3F5] transition"
              >
                {pendingConfirmation.kind === "anomaly" ? "Edit set" : "Return to editing"}
              </button>
              <button
                type="button"
                onClick={handleConfirmPendingSet}
                className="min-h-[44px] rounded-xl bg-cyan-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-cyan-700 transition"
              >
                {pendingConfirmation.kind === "anomaly"
                  ? "Yes, I completed this set"
                  : "Confirm completion"}
              </button>
            </div>
          </div>
        </div>
      )}

      {showLeaveConfirm && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="leave-workout-title"
          data-testid="leave-workout-dialog"
          className="fixed inset-0 z-[75] flex items-end sm:items-center justify-center bg-black/50 p-4"
        >
          <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-cyan-50 text-cyan-700">
                <AlertTriangle size={20} />
              </div>
              <div className="min-w-0 flex-1">
                <h2
                  id="leave-workout-title"
                  className="text-base font-bold text-[#111827]"
                >
                  Leave active workout?
                </h2>
                <p className="mt-2 text-sm text-[#4B5563] break-words leading-relaxed">
                  Leaving will not complete or discard this workout. Saved sets and offline queued updates stay preserved so you can resume anytime.
                </p>
              </div>
            </div>

            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5 pt-1">
              <button
                type="button"
                data-testid="leave-workout-confirm"
                onClick={() => {
                  setShowLeaveConfirm(false);
                  if ((getHistoryIndex() ?? 0) > 0) {
                    navigate(-1);
                  } else {
                    navigate("/workouts");
                  }
                }}
                className="min-h-[44px] rounded-xl border border-[#E5E7EB] bg-[#F7F8FA] px-4 py-2.5 text-sm font-bold text-[#374151] hover:bg-[#F1F3F5] transition"
              >
                Leave workout
              </button>
              <button
                type="button"
                data-testid="stay-in-workout-button"
                onClick={() => setShowLeaveConfirm(false)}
                className="min-h-[44px] rounded-xl bg-cyan-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-cyan-700 transition"
              >
                Stay in workout
              </button>
            </div>
          </div>
        </div>
      )}

      {!isKeyboardOpen && (
        <div className="fixed bottom-0 left-0 right-0 border-t border-[#E5E7EB] bg-[#FFFFFF]/95 backdrop-blur-md p-3.5 sm:p-4 pb-[calc(env(safe-area-inset-bottom,0px)+0.875rem)] z-50 shadow-[0_-4px_6px_-1px_rgba(0,0,0,0.05)]">
          <div className="mx-auto max-w-5xl flex justify-between items-center gap-4">
            <div className="hidden md:flex flex-1 items-center gap-6">
              <span className="text-sm font-bold text-[#6B7280] flex items-center gap-2">
                <div className="w-8 h-8 rounded-full bg-[#F1F3F5] flex items-center justify-center">
                  <Dumbbell size={16} className="text-[#111827]" />
                </div>
                {completedExercisesCount} / {localSession.exercises.length} Exercises
              </span>
              <span className="text-sm font-bold text-[#6B7280] flex items-center gap-2">
                <div className="w-8 h-8 rounded-full bg-[#F1F3F5] flex items-center justify-center">
                  <CheckCircle size={16} className="text-[#111827]" />
                </div>
                {totalSets} Sets Completed
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                void handleFinishWorkout();
              }}
              disabled={completeMutation.isPending || updateMutation.isPending}
              className="w-full md:w-auto md:min-w-[min(280px,100%)] min-h-[48px] rounded-2xl bg-cyan-600 py-3 px-4 sm:px-8 font-bold text-white shadow-sm transition hover:bg-cyan-700 active:scale-[0.98] disabled:opacity-50 leading-tight text-center"
            >
              {completeMutation.isPending ? "Finishing..." : "Finish Workout"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
