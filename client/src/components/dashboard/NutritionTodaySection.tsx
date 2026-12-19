import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Utensils, CheckCircle, AlertTriangle, Info, Clock } from "lucide-react";
import { getTodayOverview } from "../../services/nutrition.service";

const getLocalDate = () => {
  const today = new Date();
  const year = today.getFullYear();
  const month = String(today.getMonth() + 1).padStart(2, "0");
  const day = String(today.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

export default function NutritionTodaySection() {
  const localDate = getLocalDate();

  const { data: overview, isLoading, isError } = useQuery({
    queryKey: ["nutrition", "today-overview", localDate],
    queryFn: () => getTodayOverview(localDate),
    staleTime: 5 * 60 * 1000,
  });

  if (isLoading) {
    return (
      <section>
        <h2 className="mb-3 text-sm font-bold tracking-wider text-[#6B7280] uppercase flex items-center gap-2">
          <Utensils className="text-cyan-600" size={16} />
          Nutrition Today
        </h2>
        <div className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-5 sm:p-6 shadow-sm animate-pulse">
          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-4 items-start">
            <div className="space-y-3 lg:col-span-1">
              <div className="flex justify-between items-end">
                <div className="h-5 w-16 bg-[#E5E7EB] rounded" />
                <div className="h-4 w-20 bg-[#E5E7EB] rounded" />
              </div>
              <div className="h-2.5 w-full bg-[#F1F3F5] rounded-full" />
              <div className="h-3 w-8 bg-[#E5E7EB] rounded ml-auto" />
            </div>
            <div className="space-y-3 lg:col-span-1">
              <div className="flex justify-between items-end">
                <div className="h-5 w-16 bg-[#E5E7EB] rounded" />
                <div className="h-4 w-20 bg-[#E5E7EB] rounded" />
              </div>
              <div className="h-2.5 w-full bg-[#F1F3F5] rounded-full" />
              <div className="h-3 w-8 bg-[#E5E7EB] rounded ml-auto" />
            </div>
            <div className="lg:col-span-2 grid grid-cols-2 gap-4">
              <div className="space-y-3">
                <div className="h-4 w-16 bg-[#E5E7EB] rounded" />
                <div className="h-4 w-16 bg-[#E5E7EB] rounded" />
              </div>
              <div className="space-y-3">
                <div className="h-4 w-28 bg-[#E5E7EB] rounded" />
                <div className="h-4 w-24 bg-[#F1F3F5] rounded" />
              </div>
            </div>
          </div>
        </div>
      </section>
    );
  }

  if (isError || !overview) {
    return (
      <section>
        <h2 className="mb-3 text-sm font-bold tracking-wider text-[#6B7280] uppercase flex items-center gap-2">
          <Utensils className="text-cyan-600" size={16} />
          Nutrition Today
        </h2>
        <div className="rounded-2xl border border-red-200 bg-red-50 p-5 text-center shadow-sm">
          <p className="text-sm font-medium text-red-700">
            Nutrition data is currently unavailable.
          </p>
        </div>
      </section>
    );
  }

  const { nutrition, targets, progress, workout, status, trackingStatus, isDayComplete } = overview;

  const hasNutritionLogs =
    nutrition.calories > 0 ||
    nutrition.protein > 0 ||
    nutrition.carbs > 0 ||
    nutrition.fat > 0;
  const resolvedTrackingStatus = trackingStatus ?? "unknown";
  const resolvedDayComplete = typeof isDayComplete === "boolean" ? isDayComplete : resolvedTrackingStatus === "complete";

  if (!hasNutritionLogs && !workout.hasWorkout && !targets) {
    return (
      <section>
        <h2 className="mb-3 text-sm font-bold tracking-wider text-[#6B7280] uppercase flex items-center gap-2">
          <Utensils className="text-cyan-600" size={16} />
          Nutrition Today
        </h2>
        <div className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-6 text-center shadow-sm">
          <p className="text-sm text-[#6B7280]">
            Complete your profile to set personalized nutrition targets.
          </p>
          <Link
            to="/profile"
            className="mt-4 inline-flex min-h-[44px] items-center justify-center rounded-xl bg-cyan-600 px-4 py-2 text-sm font-semibold text-white hover:bg-cyan-700 transition"
          >
            Complete Profile
          </Link>
        </div>
      </section>
    );
  }

  if (!hasNutritionLogs && !workout.hasWorkout && targets) {
    return (
      <section>
        <h2 className="mb-3 text-sm font-bold tracking-wider text-[#6B7280] uppercase flex items-center gap-2">
          <Utensils className="text-cyan-600" size={16} />
          Nutrition Today
        </h2>
        <div className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-6 text-center shadow-sm">
          <p className="text-sm text-[#6B7280]">No nutrition logged today.</p>
        </div>
      </section>
    );
  }

  const getStatusIcon = (st: string) => {
    if (st === "target_reached") return <CheckCircle size={16} className="text-emerald-600 shrink-0" />;
    if (st === "on_track") return <CheckCircle size={16} className="text-cyan-600 shrink-0" />;
    if (st === "no_target") return <Info size={16} className="text-[#6B7280] shrink-0" />;
    return <AlertTriangle size={16} className="text-amber-500 shrink-0" />;
  };

  const getStatusText = (type: string, st: string) => {
    if (st === "target_reached") return `${type} target reached`;
    if (st === "on_track") return `${type} on track`;
    if (st === "no_target") return "No target set";
    return `${type} below target`;
  };

  return (
    <section className="min-w-0">
      <h2 className="mb-3 text-sm font-bold tracking-wider text-[#6B7280] uppercase flex items-center gap-2">
        <Utensils className="text-cyan-600 shrink-0" size={16} />
        <span>Nutrition Today</span>
      </h2>
      <div className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-5 sm:p-6 shadow-sm min-w-0">
        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-4 items-start">
          <div className="space-y-2 lg:col-span-1 min-w-0">
            <div className="flex flex-wrap justify-between items-end gap-1">
              <span className="font-bold text-[#111827]">Calories</span>
              <span className="text-sm font-bold text-cyan-700">
                {nutrition.calories.toLocaleString()}{" "}
                {targets ? `/ ${targets.calories.toLocaleString()} kcal` : "kcal"}
              </span>
            </div>
            {targets && progress ? (
              <>
                <div className="h-2.5 w-full bg-[#F1F3F5] rounded-full overflow-hidden">
                  <div
                    className="h-full bg-cyan-600 transition-all duration-500 ease-out"
                    style={{ width: `${progress.caloriesPercent}%` }}
                  />
                </div>
                <div className="text-right text-xs font-medium text-[#6B7280]">
                  {progress.caloriesPercent}% of est. target
                </div>
              </>
            ) : (
              <div className="text-xs text-[#6B7280] italic mt-1">Target not set</div>
            )}
          </div>

          <div className="space-y-2 lg:col-span-1 min-w-0">
            <div className="flex flex-wrap justify-between items-end gap-1">
              <span className="font-bold text-[#111827]">Protein</span>
              <span className="text-sm font-bold text-cyan-700">
                {nutrition.protein.toLocaleString()}{" "}
                {targets ? `/ ${targets.protein.toLocaleString()} g` : "g"}
              </span>
            </div>
            {targets && progress ? (
              <>
                <div className="h-2.5 w-full bg-[#F1F3F5] rounded-full overflow-hidden">
                  <div
                    className="h-full bg-cyan-600 transition-all duration-500 ease-out"
                    style={{ width: `${progress.proteinPercent}%` }}
                  />
                </div>
                <div className="text-right text-xs font-medium text-[#6B7280]">
                  {progress.proteinPercent}% of est. target
                </div>
              </>
            ) : (
              <div className="text-xs text-[#6B7280] italic mt-1">Target not set</div>
            )}
          </div>

          <div className="lg:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-4 min-w-0">
            <div className="space-y-3 sm:pl-4 sm:border-l border-[#E5E7EB]">
              <div>
                <p className="text-xs font-bold text-[#6B7280] uppercase tracking-wider mb-0.5">
                  Carbs
                </p>
                <p className="font-bold text-[#111827]">{nutrition.carbs} g</p>
              </div>
              <div>
                <p className="text-xs font-bold text-[#6B7280] uppercase tracking-wider mb-0.5">
                  Fat
                </p>
                <p className="font-bold text-[#111827]">{nutrition.fat} g</p>
              </div>
            </div>

            <div className="space-y-3 min-w-0">
              <div>
                <p className="text-xs font-bold text-[#6B7280] uppercase tracking-wider mb-0.5">
                  Today's Training
                </p>
                <p className="font-bold text-[#111827] break-words [overflow-wrap:anywhere]">
                  {workout.hasWorkout ? workout.workoutName : "No workout scheduled"}
                </p>
              </div>
              <div>
                <p className="text-xs font-bold text-[#6B7280] uppercase tracking-wider mb-1">
                  Nutrition Status
                </p>
                <div className="space-y-1">
                  {!targets ? (
                    <div className="flex flex-col gap-1.5 text-sm text-[#6B7280]">
                      <div className="flex items-start gap-1.5">
                        <Info size={14} className="mt-0.5 shrink-0" />
                        <span>Complete your profile to set personalized nutrition targets.</span>
                      </div>
                      <Link
                        to="/profile"
                        className="text-cyan-700 hover:text-cyan-800 font-semibold ml-5"
                      >
                        Complete Profile
                      </Link>
                    </div>
                  ) : !hasNutritionLogs ? (
                    <div className="flex items-center gap-1.5 text-sm text-[#6B7280]">
                      <AlertTriangle size={14} className="shrink-0 text-amber-500" />
                      <span>No nutrition logged</span>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center gap-1.5 text-sm text-[#374151]">
                        {resolvedDayComplete ? (
                          <CheckCircle size={16} className="text-emerald-600 shrink-0" />
                        ) : (
                          <Clock size={14} className="text-amber-600 shrink-0" />
                        )}
                        <span data-testid="dashboard-nutrition-tracking-status" className="font-medium">
                          {resolvedDayComplete
                            ? "Day confirmed complete"
                            : resolvedTrackingStatus === "partial"
                              ? "Partial log (still logging)"
                              : "Log completeness unconfirmed"}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 text-sm text-[#374151]">
                        {getStatusIcon(status.protein)}
                        <span>{getStatusText("Protein", status.protein)}</span>
                      </div>
                      <div className="flex items-center gap-1.5 text-sm text-[#374151]">
                        {getStatusIcon(status.calories)}
                        <span>{getStatusText("Calories", status.calories)}</span>
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
