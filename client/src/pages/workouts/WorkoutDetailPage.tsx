import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useParams, useNavigate } from "react-router-dom";
import { ArrowLeft, Edit3 } from "lucide-react";
import toast from "react-hot-toast";
import { getWorkoutById, getTodayRecommendation } from "../../services/workout.service";
import { startWorkout, getActiveWorkout } from "../../services/workoutSession.service";
import { getErrorMessage } from "../../services/api";
import Loader from "../../components/ui/Loader";
import ProgressionTargetPreview from "./components/ProgressionTargetPreview";

export default function WorkoutDetailPage() {
  const { id } = useParams<{ id: string }>();

  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const { data: recommendationData } = useQuery({
    queryKey: ["workout", "recommendation", "today"],
    queryFn: getTodayRecommendation,
    staleTime: 5 * 60 * 1000,
  });

  const isRecommended = recommendationData?.recommendation?.workoutId === id;

  const { data: workout, isLoading, isError, error: loadError, refetch } = useQuery({
    queryKey: ["workouts", id],
    queryFn: () => getWorkoutById(id!),
    enabled: !!id,
  });

  const { data: activeSession } = useQuery({
    queryKey: ["activeWorkout"],
    queryFn: getActiveWorkout,
  });

  const startMutation = useMutation({
    mutationFn: () => startWorkout(id!),
    onSuccess: (session) => {
      queryClient.invalidateQueries({ queryKey: ["activeWorkout"] });
      navigate(`/workouts/session/${session.id}`);
    },
    onError: (error: unknown) => {
      toast.error(getErrorMessage(error));
    },
  });

  if (isLoading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <Loader />
      </div>
    );
  }

  if (isError || !workout) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-center text-red-700 space-y-3">
        <p className="font-semibold">{getErrorMessage(loadError)}</p>
        <button
          type="button"
          onClick={() => void refetch()}
          className="inline-flex items-center justify-center rounded-lg border border-red-200 bg-white px-4 py-2 text-xs font-bold text-red-700 hover:bg-red-100 min-h-[40px]"
        >
          Try Again
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-8">
      {/* 🌟 Navigation & Actions ──────────────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to="/workouts"
          className="min-h-[44px] inline-flex items-center gap-2 text-sm font-semibold text-[#6B7280] transition hover:text-[#111827]"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Workouts
        </Link>

        <Link
          to={`/workouts/${workout.id}/edit`}
          className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-[#FFFFFF] border border-[#E5E7EB] px-4 py-2 text-sm font-semibold text-[#111827] transition hover:bg-[#F7F8FA] shadow-sm"
        >
          <Edit3 className="h-4 w-4" />
          Edit
        </Link>
      </div>

      {isRecommended && recommendationData?.recommendation && (
        <div className="rounded-2xl border border-cyan-200 bg-cyan-50/50 p-6 mb-8 mt-8 shadow-sm">
          <div className="flex items-center gap-2 mb-2">
            <div className="bg-cyan-600 text-white text-xs font-bold px-2.5 py-1 rounded-md uppercase tracking-wider">
              Today's Workout
            </div>
            <div className="text-cyan-700 text-sm font-semibold ml-auto flex items-center gap-2">
              <span>Readiness</span>
              <span className="bg-cyan-100 text-cyan-800 px-2.5 py-1 rounded-lg font-bold">{recommendationData.recommendation.readinessScore} / 100</span>
            </div>
          </div>
          <h2 className="text-xl font-bold text-[#111827] mb-2">Why this workout?</h2>
          <p className="text-[#4B5563]">{recommendationData.recommendation.reason}</p>
        </div>
      )}

      {/* 🌟 Header ──────────────────────────────────────────────────────────── */}
      <div className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-6 sm:p-8 shadow-sm">
        <h1 className="text-2xl sm:text-3xl font-bold text-[#111827]">{workout.name}</h1>
        {workout.description && (
          <p className="mt-3 text-base sm:text-lg text-[#6B7280]">{workout.description}</p>
        )}
        <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4 text-sm font-medium text-[#6B7280]">
            <span>Created: {new Date(workout.createdAt).toLocaleDateString()}</span>
            <span>&bull;</span>
            <span>{workout.exercises.length} exercises</span>
          </div>

          <div className="flex flex-col items-end gap-2">
            {activeSession ? (
              <div className="text-right">
                <p className="mb-2 text-sm text-amber-600 font-medium">You already have an active workout.</p>
                <Link
                  to={`/workouts/session/${activeSession.id}`}
                  className="inline-block rounded-xl bg-amber-600 px-6 py-2.5 font-bold text-white transition hover:bg-amber-700 shadow-sm"
                >
                  Resume Workout
                </Link>
              </div>
            ) : (
              <button
                onClick={() => startMutation.mutate()}
                disabled={startMutation.isPending}
                className="rounded-xl bg-cyan-600 px-6 py-2.5 font-bold text-white transition hover:bg-cyan-700 disabled:opacity-50 shadow-sm"
              >
                {startMutation.isPending ? "Starting..." : "Start Workout"}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* ── Exercises List ─────────────────────────────────────────────────── */}
      <div className="space-y-4">
        <h2 className="text-xl font-bold text-[#111827]">Exercises</h2>
        <div className="grid gap-4">
          {workout.exercises.map((exercise, index) => (
            <div
              key={index}
              className="flex flex-col rounded-xl border border-[#E5E7EB] bg-[#FFFFFF] p-5 sm:p-6 shadow-sm"
            >
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-4">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-cyan-50 font-bold text-cyan-600 border border-cyan-100">
                    {index + 1}
                  </div>
                  <h3 className="text-lg font-bold text-[#111827]">
                    {exercise.name}
                  </h3>
                </div>

                <div className="flex flex-wrap items-center gap-6 sm:justify-end">
                  <div className="text-center">
                    <div className="text-xs font-bold text-[#6B7280] uppercase tracking-wider">Sets</div>
                    <div className="font-bold text-[#111827]">{exercise.sets}</div>
                  </div>
                  <div className="text-center">
                    <div className="text-xs font-bold text-[#6B7280] uppercase tracking-wider">Reps</div>
                    <div className="font-bold text-[#111827]">{exercise.reps}</div>
                  </div>
                  {exercise.weight !== undefined && (
                    <div className="text-center">
                      <div className="text-xs font-bold text-[#6B7280] uppercase tracking-wider">Weight</div>
                      <div className="font-bold text-[#111827]">
                        {exercise.weight} kg
                      </div>
                    </div>
                  )}
                </div>
              </div>
              <div className="w-full mt-4">
                <ProgressionTargetPreview 
                  exerciseName={exercise.name} 
                  plannedSets={exercise.sets} 
                  plannedReps={exercise.reps} 
                />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
