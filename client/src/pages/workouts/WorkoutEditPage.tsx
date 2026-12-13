import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useParams } from "react-router-dom";
import toast from "react-hot-toast";
import { getWorkoutById, updateWorkout } from "../../services/workout.service";
import { getErrorMessage } from "../../services/api";
import WorkoutForm from "./components/WorkoutForm";
import Loader from "../../components/ui/Loader";

export default function WorkoutEditPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const { data: workout, isLoading, isError, error, refetch } = useQuery({
    queryKey: ["workouts", id],
    queryFn: () => getWorkoutById(id!),
    enabled: !!id,
  });

  const mutation = useMutation({
    mutationFn: (data: any) => updateWorkout(id!, data),
    onSuccess: () => {
      toast.success("Workout updated successfully!");
      queryClient.invalidateQueries({ queryKey: ["workouts"] });
      queryClient.invalidateQueries({ queryKey: ["workouts", id] });
      navigate(`/workouts/${id}`);
    },
    onError: (err) => {
      toast.error(getErrorMessage(err));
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
        <p className="font-semibold">{getErrorMessage(error)}</p>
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
    <div className="mx-auto max-w-3xl space-y-8">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold text-[#111827]">Edit Workout</h1>
        <p className="mt-1 sm:mt-2 text-sm sm:text-base text-[#6B7280]">
          Make changes to your routine.
        </p>
      </div>

      <WorkoutForm
        initialData={workout}
        onSubmit={(data) => mutation.mutate(data)}
        isSubmitting={mutation.isPending}
        submitLabel="Save Changes"
      />
    </div>
  );
}
