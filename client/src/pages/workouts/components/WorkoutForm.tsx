import { useFieldArray, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Link } from "react-router-dom";
import { Plus, Trash2 } from "lucide-react";
import { useState, useEffect } from "react";
import { ExerciseSelector } from "./ExerciseSelector";
import { useBackOverlay } from "../../../hooks/useBackOverlay";


// Note: we mirror the exact Zod schema used on the backend
const exerciseSchema = z.object({
  name: z
    .string()
    .min(1, "Exercise name is required")
    .max(100, "Must be 100 characters or fewer"),
  sets: z
    .number({ message: "Sets must be a number" })
    .int("Sets must be a whole number")
    .min(1, "Must be at least 1 set"),
  reps: z
    .number({ message: "Reps must be a number" })
    .int("Reps must be a whole number")
    .min(1, "Must be at least 1 rep"),
  weight: z
    .number({ message: "Weight must be a number" })
    .min(0, "Weight cannot be negative")
    .optional(),
});

const workoutSchema = z.object({
  name: z
    .string()
    .min(1, "Workout name is required")
    .max(100, "Must be 100 characters or fewer"),
  description: z.string().max(500, "Must be 500 characters or fewer").optional(),
  exercises: z
    .array(exerciseSchema)
    .min(1, "At least one exercise is required"),
});

type WorkoutFormData = z.infer<typeof workoutSchema>;

interface WorkoutFormProps {
  initialData?: Partial<WorkoutFormData>;
  onSubmit: (data: WorkoutFormData) => void;
  isSubmitting: boolean;
  submitLabel: string;
}

export default function WorkoutForm({
  initialData,
  onSubmit,
  isSubmitting,
  submitLabel,
}: WorkoutFormProps) {
  const [selectingExerciseIndex, setSelectingExerciseIndex] = useState<number | null>(null);

  useBackOverlay(
    selectingExerciseIndex !== null,
    () => setSelectingExerciseIndex(null),
    { id: "exercise-selector-modal" }
  );

  const {
    register,
    control,
    handleSubmit,
    setValue,
    watch,
    reset,
    formState: { errors },
  } = useForm<WorkoutFormData>({
    resolver: zodResolver(workoutSchema),
    defaultValues: {
      name: initialData?.name || "",
      description: initialData?.description || "",
      exercises: initialData?.exercises?.length
        ? initialData.exercises
        : [{ name: "", sets: 1, reps: 1, weight: undefined }],
    },
  });

  useEffect(() => {
    if (initialData) {
      reset({
        name: initialData?.name || "",
        description: initialData?.description || "",
        exercises: initialData?.exercises?.length
          ? initialData.exercises
          : [{ name: "", sets: 1, reps: 1, weight: undefined }],
      });
    }
  }, [initialData, reset]);

  const { fields, append, remove } = useFieldArray({
    control,
    name: "exercises",
  });

  return (
    <>
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-8">
        {/* ── Workout Details ──────────────────────────────────────────────── */}
        <div className="space-y-4 rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-6 shadow-sm">
          <div>
            <label htmlFor="name" className="block text-sm font-bold text-[#111827]">
              Workout Name *
            </label>
            <input
              {...register("name")}
              id="name"
              className="mt-1 block w-full rounded-xl border border-[#E5E7EB] bg-[#F7F8FA] px-3.5 py-2.5 text-base sm:text-sm text-[#111827] placeholder-[#9CA3AF] focus:border-cyan-500 focus:bg-[#FFFFFF] focus:outline-none focus:ring-1 focus:ring-cyan-500 transition"
              placeholder="e.g. Push Day"
            />
            {errors.name && (
              <p className="mt-1 text-sm text-red-500">{errors.name.message}</p>
            )}
          </div>

          <div>
            <label
              htmlFor="description"
              className="block text-sm font-bold text-[#111827]"
            >
              Description
            </label>
            <textarea
              {...register("description")}
              id="description"
              rows={3}
              className="mt-1 block w-full rounded-xl border border-[#E5E7EB] bg-[#F7F8FA] px-3.5 py-2.5 text-base sm:text-sm text-[#111827] placeholder-[#9CA3AF] focus:border-cyan-500 focus:bg-[#FFFFFF] focus:outline-none focus:ring-1 focus:ring-cyan-500 transition"
              placeholder="e.g. Chest, shoulders, and triceps focus"
            />
            {errors.description && (
              <p className="mt-1 text-sm text-red-500">
                {errors.description.message}
              </p>
            )}
          </div>
        </div>

        {/* ── Exercises ────────────────────────────────────────────────────── */}
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xl font-bold text-[#111827]">Exercises</h2>
            <button
              type="button"
              onClick={() => append({ name: "", sets: 1, reps: 1, weight: undefined })}
              className="min-h-[44px] flex items-center gap-2 rounded-xl border border-[#E5E7EB] bg-[#FFFFFF] px-4 py-2 text-sm font-semibold text-[#374151] hover:bg-[#F7F8FA] shadow-sm transition"
            >
              <Plus className="h-4 w-4" />
              Add Exercise
            </button>
          </div>

          {errors.exercises?.root && (
            <p className="text-sm text-red-500">{errors.exercises.root.message}</p>
          )}

          <div className="space-y-4">
            {fields.map((field, index) => {
              const watchedName = watch(`exercises.${index}.name`);
              return (
              <div
                key={field.id}
                className="@container relative rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-4 sm:p-5 shadow-sm transition-colors focus-within:border-cyan-500"
              >
                <button
                  type="button"
                  onClick={() => remove(index)}
                  className="absolute right-3 top-3 min-h-[44px] min-w-[44px] flex items-center justify-center text-[#9CA3AF] hover:text-red-500 rounded-xl hover:bg-red-50 transition"
                  title="Remove Exercise"
                  aria-label="Remove exercise"
                >
                  <Trash2 className="h-5 w-5" />
                </button>

                <div className="mb-4 pr-12">
                  <label className="block text-sm font-bold text-[#111827]">
                    Exercise Name *
                  </label>
                  <div className="mt-1 flex flex-col gap-2 @[24rem]:flex-row @[24rem]:items-center">
                    {watchedName ? (
                      <>
                        <div className="flex-1 min-w-0 font-semibold text-[#111827] bg-[#F7F8FA] px-3.5 py-2.5 rounded-xl border border-[#E5E7EB] break-words">
                          {watchedName}
                        </div>
                        <button
                          type="button"
                          onClick={() => setSelectingExerciseIndex(index)}
                          className="min-h-[44px] rounded-xl bg-[#FFFFFF] border border-[#E5E7EB] px-4 py-2 text-sm font-semibold text-[#374151] hover:bg-[#F7F8FA] shadow-sm focus:outline-none transition-colors text-center leading-tight"
                        >
                          Change Exercise
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setSelectingExerciseIndex(index)}
                        className="w-full sm:w-auto min-h-[44px] flex items-center justify-center gap-2 rounded-xl border border-dashed border-[#D1D5DB] bg-[#F7F8FA] px-4 py-2.5 text-sm font-semibold text-cyan-600 hover:bg-[#FFFFFF] hover:border-cyan-500 transition-colors"
                      >
                        <Plus className="w-4 h-4 shrink-0" />
                        Select Exercise
                      </button>
                    )}
                  </div>
                  {errors.exercises?.[index]?.name && (
                    <p className="mt-1 text-sm text-red-500">
                      {errors.exercises[index]?.name?.message}
                    </p>
                  )}
                  {/* Hidden input to keep react-hook-form happy with registration if needed, though setValue handles it */}
                  <input type="hidden" {...register(`exercises.${index}.name`)} />
                </div>

                <div className="grid grid-cols-1 @[22rem]:grid-cols-3 gap-3 sm:gap-4">
                  <div>
                    <label className="block text-xs font-bold text-[#6B7280] uppercase tracking-wider mb-1">
                      Sets *
                    </label>
                    <input
                      type="number"
                      {...register(`exercises.${index}.sets`, { valueAsNumber: true })}
                      className="mt-1 block w-full min-h-[44px] rounded-xl border border-[#E5E7EB] bg-[#F7F8FA] px-3 py-2 text-base sm:text-sm text-[#111827] placeholder-[#9CA3AF] focus:border-cyan-500 focus:bg-[#FFFFFF] focus:outline-none focus:ring-1 focus:ring-cyan-500 transition"
                    />
                    {errors.exercises?.[index]?.sets && (
                      <p className="mt-1 text-sm text-red-500">
                        {errors.exercises[index]?.sets?.message}
                      </p>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#6B7280] uppercase tracking-wider mb-1">
                      Reps *
                    </label>
                    <input
                      type="number"
                      {...register(`exercises.${index}.reps`, { valueAsNumber: true })}
                      className="mt-1 block w-full min-h-[44px] rounded-xl border border-[#E5E7EB] bg-[#F7F8FA] px-3 py-2 text-base sm:text-sm text-[#111827] placeholder-[#9CA3AF] focus:border-cyan-500 focus:bg-[#FFFFFF] focus:outline-none focus:ring-1 focus:ring-cyan-500 transition"
                    />
                    {errors.exercises?.[index]?.reps && (
                      <p className="mt-1 text-sm text-red-500">
                        {errors.exercises[index]?.reps?.message}
                      </p>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#6B7280] uppercase tracking-wider mb-1">
                      Weight (kg)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min={0}
                      {...register(`exercises.${index}.weight`, {
                        setValueAs: (v) => {
                          if (v === "" || v === null || v === undefined) return undefined;
                          const num = Number(v);
                          return Number.isNaN(num) ? undefined : num;
                        },
                      })}
                      className="mt-1 block w-full min-h-[44px] rounded-xl border border-[#E5E7EB] bg-[#F7F8FA] px-3 py-2 text-base sm:text-sm text-[#111827] placeholder-[#9CA3AF] focus:border-cyan-500 focus:bg-[#FFFFFF] focus:outline-none focus:ring-1 focus:ring-cyan-500 transition"
                      placeholder="Optional"
                    />
                    {errors.exercises?.[index]?.weight && (
                      <p className="mt-1 text-sm text-red-500">
                        {errors.exercises[index]?.weight?.message}
                      </p>
                    )}
                  </div>
                </div>
              </div>
              );
            })}
          </div>
        </div>

        {/* ── Form Actions ─────────────────────────────────────────────────── */}
        <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-3 sm:gap-4 border-t border-[#E5E7EB] pt-6">
          <Link
            to="/workouts"
            className="min-h-[44px] inline-flex items-center justify-center rounded-xl border border-[#E5E7EB] bg-[#FFFFFF] px-4 py-2.5 text-sm font-semibold text-[#6B7280] transition hover:text-[#111827] hover:bg-[#F7F8FA]"
          >
            Cancel
          </Link>
          <button
            type="submit"
            disabled={isSubmitting}
            className="min-h-[44px] flex items-center justify-center rounded-xl bg-cyan-600 px-6 py-2.5 font-bold text-white transition hover:bg-cyan-700 disabled:opacity-50 shadow-sm"
          >
            {isSubmitting ? "Saving..." : submitLabel}
          </button>
        </div>
      </form>

      {/* ── Exercise Selector Modal ──────────────────────────────────────── */}
      {selectingExerciseIndex !== null && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 p-2 sm:p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Select exercise"
          onClick={() => setSelectingExerciseIndex(null)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              setSelectingExerciseIndex(null);
            }
          }}
        >
          <div className="w-full max-w-3xl min-w-0" onClick={(e) => e.stopPropagation()}>
            <ExerciseSelector
              onSelect={(exercise) => {
                setValue(`exercises.${selectingExerciseIndex}.name`, exercise.name, {
                  shouldValidate: true,
                  shouldDirty: true,
                });
                setSelectingExerciseIndex(null);
              }}
              onCancel={() => setSelectingExerciseIndex(null)}
            />
          </div>
        </div>
      )}
    </>
  );
}
