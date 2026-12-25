import { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { getExerciseRecommendation } from "../../../services/progression.service";
import type {
  LatestPerformance,
  ProgressionResponse,
  RecommendationConfidence,
} from "../../../types";

interface Props {
  exerciseName: string;
  plannedSets: number;
  plannedReps: number;
  variant?: "card" | "embedded";
  onDataLoaded?: (response: ProgressionResponse) => void;
}

const CONFIDENCE_META: Record<
  RecommendationConfidence,
  { label: string; badgeClass: string }
> = {
  high: {
    label: "High",
    badgeClass: "bg-emerald-50 text-emerald-800 border-emerald-200",
  },
  medium: {
    label: "Medium",
    badgeClass: "bg-cyan-50 text-cyan-800 border-cyan-200",
  },
  low: {
    label: "Low",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
  },
};

function formatPreviousPerformance(latest: LatestPerformance): string {
  const setsCount = latest.setsCompleted;
  const setsLabel = `${setsCount} ${setsCount === 1 ? "set" : "sets"}`;
  const weightLabel = latest.weight > 0 ? `${latest.weight} kg` : "Bodyweight";

  if (Array.isArray(latest.sets) && latest.sets.length > 0) {
    const allSameWeight = latest.sets.every((s) => s.weight === latest.sets![0].weight);
    if (allSameWeight) {
      const uniformWeight = latest.sets[0].weight > 0 ? `${latest.sets[0].weight} kg` : "Bodyweight";
      const repsList = latest.sets.map((s) => s.reps).join(", ");
      return `${uniformWeight} · ${setsLabel} (${repsList} reps)`;
    }
    const perSetSummary = latest.sets
      .map((s) => `${s.weight > 0 ? `${s.weight} kg` : "BW"} × ${s.reps}`)
      .join(", ");
    return `${setsLabel} · ${perSetSummary}`;
  }

  return `${weightLabel} · ${setsLabel} · ${latest.totalReps} total reps`;
}

function formatSessionCount(count: number): string {
  const safeCount = Number.isFinite(count) && count >= 0 ? Math.trunc(count) : 0;
  return `Based on ${safeCount} ${safeCount === 1 ? "session" : "sessions"}.`;
}

export default function ProgressionTargetPreview({
  exerciseName,
  plannedSets,
  plannedReps,
  variant = "card",
  onDataLoaded,
}: Props) {
  const isEmbedded = variant === "embedded";
  const lastReportedKeyRef = useRef<string | null>(null);
  const hasValidParams =
    typeof exerciseName === "string" &&
    exerciseName.trim().length > 0 &&
    plannedSets >= 1 &&
    plannedReps >= 1;

  const { data, isLoading, isError } = useQuery({
    queryKey: ["progression", "recommendation", exerciseName, plannedSets, plannedReps],
    queryFn: () => getExerciseRecommendation(exerciseName, plannedSets, plannedReps),
    enabled: hasValidParams,
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
    refetchOnMount: false,
    retry: 1,
  });

  useEffect(() => {
    if (!data || !onDataLoaded) return;
    const reportKey = `${data.exerciseName}:${data.basedOnSessions}:${data.latestPerformance?.sets?.length ?? 0}:${data.latestPerformance?.totalReps ?? 0}`;
    if (lastReportedKeyRef.current === reportKey) return;
    lastReportedKeyRef.current = reportKey;
    onDataLoaded(data);
  }, [data, onDataLoaded]);

  if (isLoading) {
    return (
      <div
        role="status"
        aria-label="Loading progression target"
        data-testid="progression-target-loading"
        className={`${
          isEmbedded
            ? "border-b border-[#E5E7EB]"
            : "rounded-xl border border-[#E5E7EB]"
        } bg-[#F7F8FA] px-3 sm:px-4 py-3 animate-pulse`}
      >
        <div className="h-3 w-36 rounded bg-[#E5E7EB]" />
        <div className="mt-2 flex flex-wrap gap-2">
          <div className="h-5 w-20 rounded bg-[#E5E7EB]" />
          <div className="h-5 w-28 rounded bg-[#E5E7EB]" />
        </div>
        <div className="mt-2 h-3 w-3/4 rounded bg-[#E5E7EB]" />
      </div>
    );
  }

  if (isError) {
    return (
      <div
        data-testid="progression-target-error"
        className={`${
          isEmbedded
            ? "border-b border-[#E5E7EB]"
            : "rounded-xl border border-[#E5E7EB]"
        } bg-[#F7F8FA] px-3 sm:px-4 py-3 text-xs text-[#4B5563]`}
      >
        <p className="font-bold uppercase tracking-wider text-[10px] text-[#6B7280]">
          Today's Progression Target
        </p>
        <p className="mt-1 break-words leading-snug">
          Progression target unavailable right now. You can continue logging sets normally.
        </p>
      </div>
    );
  }

  if (!data || !data.recommendation) {
    return (
      <div
        data-testid="progression-target-empty"
        className={`${
          isEmbedded
            ? "border-b border-[#E5E7EB]"
            : "rounded-xl border border-[#E5E7EB]"
        } bg-[#F7F8FA] px-3 sm:px-4 py-3 text-xs text-[#4B5563]`}
      >
        <p className="font-bold uppercase tracking-wider text-[10px] text-cyan-700">
          Today's Progression Target
        </p>
        <p className="mt-1 font-medium text-[#111827] break-words leading-snug">
          No history yet — start with a comfortable working weight and clean reps to build your baseline.
        </p>
        <p className="mt-1 text-[11px] text-[#6B7280] break-words leading-snug">
          {formatSessionCount(data?.basedOnSessions ?? 0)}
        </p>
      </div>
    );
  }

  const { recommendation, confidence, basedOnSessions, reason, latestPerformance } = data;
  const confidenceMeta = CONFIDENCE_META[confidence] ?? CONFIDENCE_META.low;
  const targetWeightLabel =
    recommendation.weight > 0 ? `${recommendation.weight} kg` : "Bodyweight";
  const setsLabel = `${recommendation.sets} ${recommendation.sets === 1 ? "set" : "sets"}`;
  const repsLabel =
    recommendation.minReps === recommendation.maxReps
      ? `${recommendation.maxReps} reps`
      : `${recommendation.minReps}–${recommendation.maxReps} reps`;

  return (
    <div
      data-testid="progression-target-card"
      className={`${
        isEmbedded
          ? "border-b border-cyan-100"
          : "rounded-xl border border-cyan-100"
      } bg-cyan-50/50 px-3 sm:px-4 py-3 min-w-0`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-bold uppercase tracking-wider text-cyan-700 break-words">
            Today's Progression Target
          </p>
          <div className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1 min-w-0">
            <span
              data-testid="progression-target-weight"
              className="text-lg font-extrabold text-[#111827] tabular-nums break-words"
            >
              {targetWeightLabel}
            </span>
            <span
              data-testid="progression-target-prescription"
              className="text-sm font-semibold text-[#374151] tabular-nums break-words"
            >
              {setsLabel} × {repsLabel}
            </span>
          </div>
        </div>
        <span
          data-testid="progression-target-confidence"
          className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold shrink-0 ${confidenceMeta.badgeClass}`}
        >
          Confidence: {confidenceMeta.label}
        </span>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#4B5563] min-w-0">
        <span data-testid="progression-target-sessions" className="font-medium break-words">
          {formatSessionCount(basedOnSessions)}
        </span>
        {latestPerformance && (
          <span
            data-testid="progression-target-previous"
            className="min-w-0 break-words [overflow-wrap:anywhere]"
          >
            <span className="font-semibold text-[#374151]">Previous:</span>{" "}
            {formatPreviousPerformance(latestPerformance)}
          </span>
        )}
      </div>

      {reason && (
        <div className="mt-2 text-xs text-[#374151] min-w-0">
          <span className="font-bold text-cyan-800">Why this target?</span>{" "}
          <span
            data-testid="progression-target-reason"
            className="break-words [overflow-wrap:anywhere] leading-snug"
          >
            {reason}
          </span>
        </div>
      )}
    </div>
  );
}
