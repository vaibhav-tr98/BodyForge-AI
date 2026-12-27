import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, BookmarkPlus, History, RotateCcw, WifiOff } from "lucide-react";
import { getRecentMeals } from "../../services/mealTemplate.service";
import { useOnlineStatus } from "../../hooks/useOnlineStatus";
import { useNutritionOutbox, isTransientNutritionNetworkError } from "../../lib/nutritionOutbox";
import {
  cacheRecentMealsForUser,
  loadNutritionOfflineCache,
} from "../../lib/nutritionOfflineCache";
import { formatFriendlyDateLabel } from "../../utils/date";
import {
  MEAL_CATEGORY_LABELS,
  type RecentMeal,
} from "../../types/mealTemplate.types";

interface RecentMealsSectionProps {
  onReuseMeal: (meal: RecentMeal) => void;
  onSaveAsTemplate: (meal: RecentMeal) => void;
}

export default function RecentMealsSection({
  onReuseMeal,
  onSaveAsTemplate,
}: RecentMealsSectionProps) {
  const isOnline = useOnlineStatus();
  const outbox = useNutritionOutbox();
  const activeUserId = outbox.userId;

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["nutrition", "recent-meals", activeUserId ?? "anon", isOnline ? "online" : "offline"],
    networkMode: "always",
    queryFn: async () => {
      const readCached = async () => {
        if (!activeUserId) return null;
        const cached = await loadNutritionOfflineCache(activeUserId);
        return cached.recentMeals.length > 0
          ? { meals: cached.recentMeals, isCachedFallback: true }
          : null;
      };

      if (!isOnline) {
        const fallback = await readCached();
        return fallback ?? { meals: [], isCachedFallback: true };
      }

      try {
        const recent = await getRecentMeals(8);
        if (activeUserId) {
          void cacheRecentMealsForUser(activeUserId, recent);
        }
        return { meals: recent, isCachedFallback: false };
      } catch (err) {
        if (isTransientNutritionNetworkError(err)) {
          const fallback = await readCached();
          if (fallback) return fallback;
        }
        throw err;
      }
    },
    retry: 1,
  });

  const meals = data?.meals ?? [];

  return (
    <section
      aria-labelledby="recent-meals-heading"
      data-testid="recent-meals-section"
      className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-2xl p-4 sm:p-5 shadow-sm space-y-4 min-w-0"
    >
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <History size={18} className="text-[#4B5563] shrink-0" aria-hidden="true" />
          <h2
            id="recent-meals-heading"
            className="text-sm sm:text-base font-bold text-[#111827] uppercase tracking-wide break-words"
          >
            Recent Meals
          </h2>
        </div>
        <p className="text-xs text-[#6B7280] mt-1 break-words leading-snug">
          Derived from your real logged entries. Reusing creates a new log without altering history.
        </p>
        {(!isOnline || data?.isCachedFallback) && (
          <p className="mt-1.5 inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[10px] font-bold text-amber-800">
            <WifiOff size={11} aria-hidden="true" />
            Cached offline view
          </p>
        )}
      </div>

      {isLoading ? (
        <div className="space-y-3" aria-label="Loading recent meals">
          {[1, 2].map((i) => (
            <div
              key={i}
              className="rounded-xl border border-[#E5E7EB] bg-[#F7F8FA] p-4 animate-pulse min-h-[76px]"
            />
          ))}
        </div>
      ) : isError ? (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-center space-y-2">
          <AlertTriangle size={20} className="mx-auto text-red-500" aria-hidden="true" />
          <p className="text-xs font-medium text-red-800 break-words">
            Unable to load recent meals right now.
          </p>
          <button
            type="button"
            onClick={() => void refetch()}
            className="min-h-[44px] rounded-xl border border-[#E5E7EB] bg-white px-4 py-2 text-xs font-bold text-[#111827] hover:bg-[#F1F3F5]"
          >
            Try Again
          </button>
        </div>
      ) : meals.length === 0 ? (
        <div
          data-testid="recent-meals-empty"
          className="rounded-xl border border-dashed border-[#D1D5DB] bg-[#F7F8FA] p-4 text-center"
        >
          <p className="text-xs text-[#6B7280] break-words">
            Log a meal to see distinct recent combinations here for quick reuse.
          </p>
        </div>
      ) : (
        <div className="grid gap-3 min-w-0">
          {meals.map((meal) => (
            <article
              key={meal.id}
              data-testid={`recent-meal-card-${meal.id}`}
              className="rounded-xl border border-[#E5E7EB] bg-[#F7F8FA] p-3.5 space-y-2.5 min-w-0"
            >
              <div className="flex flex-wrap items-start justify-between gap-2 min-w-0">
                <div className="min-w-0 flex-1 basis-[10rem]">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <h3 className="text-sm font-bold text-[#111827] break-words [overflow-wrap:anywhere] leading-snug">
                      {meal.label}
                    </h3>
                    {meal.mealCategory && (
                      <span className="rounded-full border border-[#E5E7EB] bg-white px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#4B5563] shrink-0">
                        {MEAL_CATEGORY_LABELS[meal.mealCategory]}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] font-medium text-[#6B7280] mt-0.5 break-words">
                    Logged {formatFriendlyDateLabel(meal.date)} ({meal.date})
                  </p>
                  <p className="text-xs text-[#4B5563] mt-1 break-words [overflow-wrap:anywhere] leading-snug">
                    {meal.items
                      .map((item) => `${item.foodName} (${item.quantity} ${item.unit})`)
                      .join(", ")}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#E5E7EB] text-xs font-bold">
                <span className="rounded-lg bg-white border border-[#E5E7EB] px-2.5 py-1 text-[#111827] tabular-nums">
                  {meal.loggedTotals.calories} kcal
                </span>
                <div className="flex flex-wrap gap-2.5 tabular-nums">
                  <span className="text-cyan-700">P {meal.loggedTotals.protein}g</span>
                  <span className="text-blue-700">C {meal.loggedTotals.carbs}g</span>
                  <span className="text-orange-600">F {meal.loggedTotals.fat}g</span>
                </div>
              </div>

              {meal.unavailableCount > 0 && (
                <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  <AlertTriangle size={14} className="mt-0.5 shrink-0 text-amber-700" aria-hidden="true" />
                  <p className="min-w-0 break-words leading-snug">
                    {meal.unavailableCount}{" "}
                    {meal.unavailableCount === 1 ? "food is" : "foods are"} no longer available in the catalog. You can inspect or replace items before re-logging.
                  </p>
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  data-testid={`reuse-recent-meal-${meal.id}`}
                  onClick={() => onReuseMeal(meal)}
                  className="flex-1 min-w-[8rem] min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-white border border-cyan-200 px-3 py-2 text-xs font-bold text-cyan-800 hover:bg-cyan-50 transition"
                >
                  <RotateCcw size={14} aria-hidden="true" />
                  {isOnline ? "Reuse Meal" : "Reuse Offline"}
                </button>
                <button
                  type="button"
                  data-testid={`save-recent-template-${meal.id}`}
                  disabled={!isOnline || meal.unavailableCount > 0}
                  onClick={() => onSaveAsTemplate(meal)}
                  className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#E5E7EB] bg-white px-3 py-2 text-xs font-bold text-[#374151] hover:bg-[#F1F3F5] transition disabled:opacity-50"
                >
                  <BookmarkPlus size={14} aria-hidden="true" />
                  Save Template
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
