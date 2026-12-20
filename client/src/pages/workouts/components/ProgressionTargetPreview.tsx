import { useQuery } from "@tanstack/react-query";
import { getExerciseRecommendation } from "../../../services/progression.service";

interface Props {
  exerciseName: string;
  plannedSets: number;
  plannedReps: number;
}

export default function ProgressionTargetPreview({ exerciseName, plannedSets, plannedReps }: Props) {
  const { data, isLoading } = useQuery({
    queryKey: ["progression", "recommendation", exerciseName, plannedSets, plannedReps],
    queryFn: () => getExerciseRecommendation(exerciseName, plannedSets, plannedReps),
    staleTime: 5 * 60 * 1000,
  });

  if (isLoading) {
    return <div className="mt-4 text-sm text-[#6B7280]">Loading target...</div>;
  }

  if (!data || !data.recommendation) {
    return (
      <div className="mt-4 text-sm text-[#4B5563] p-4 bg-[#F7F8FA] rounded-xl border border-[#E5E7EB]">
        <span className="font-bold text-cyan-700 block mb-1">Target:</span>
        First session — focus on finding a comfortable working weight.
      </div>
    );
  }

  return (
    <div className="mt-4 rounded-xl bg-[#F7F8FA] p-4 border border-[#E5E7EB]">
      <div className="grid sm:grid-cols-2 gap-4">
        {data.latestPerformance && (
          <div className="min-w-0">
            <div className="text-xs font-bold text-[#6B7280] uppercase tracking-wider mb-1">Last Session</div>
            <div className="font-mono text-sm text-[#111827] font-medium">
              {data.latestPerformance.weight > 0 ? `${data.latestPerformance.weight} kg × ` : ""}
              {Math.round(data.latestPerformance.totalReps / Math.max(1, data.latestPerformance.setsCompleted))} reps × {data.latestPerformance.setsCompleted} sets
            </div>
          </div>
        )}
        <div className="min-w-0">
          <div className="text-xs font-bold text-cyan-700 uppercase tracking-wider mb-1">Today's Target</div>
          <div className="font-mono text-sm text-[#111827] font-bold">
            {data.recommendation.weight > 0 ? `${data.recommendation.weight} kg × ` : ""}
            {data.recommendation.minReps}–{data.recommendation.maxReps} reps × {data.recommendation.sets} sets
          </div>
        </div>
      </div>
      <div className="mt-3 text-sm text-[#4B5563] flex flex-wrap gap-1.5">
        <span className="text-cyan-700 font-semibold">Why:</span>
        <span className="min-w-0 break-words">{data.reason}</span>
      </div>
    </div>
  );
}
