import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import {
  AlertTriangle,
  Bookmark,
  Edit2,
  Plus,
  Star,
  Trash2,
  WifiOff,
  Zap,
} from "lucide-react";
import {
  deleteMealTemplate,
  listMealTemplates,
  setMealTemplateFavorite,
} from "../../services/mealTemplate.service";
import { getErrorMessage } from "../../services/api";
import { useOnlineStatus } from "../../hooks/useOnlineStatus";
import { useNutritionOutbox, isTransientNutritionNetworkError } from "../../lib/nutritionOutbox";
import {
  cacheTemplatesForUser,
  loadNutritionOfflineCache,
} from "../../lib/nutritionOfflineCache";
import {
  MEAL_CATEGORY_LABELS,
  type MealTemplate,
} from "../../types/mealTemplate.types";

interface SavedMealTemplatesSectionProps {
  onCreateNew: () => void;
  onEditTemplate: (template: MealTemplate) => void;
  onQuickLogTemplate: (template: MealTemplate) => void;
}

export default function SavedMealTemplatesSection({
  onCreateNew,
  onEditTemplate,
  onQuickLogTemplate,
}: SavedMealTemplatesSectionProps) {
  const [filterMode, setFilterMode] = useState<"all" | "favorites">("all");
  const [togglingIds, setTogglingIds] = useState<Record<string, boolean>>({});
  const queryClient = useQueryClient();
  const isOnline = useOnlineStatus();
  const outbox = useNutritionOutbox();
  const activeUserId = outbox.userId;

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["nutrition", "meal-templates", activeUserId ?? "anon", filterMode, isOnline ? "online" : "offline"],
    networkMode: "always",
    queryFn: async () => {
      const readCached = async () => {
        if (!activeUserId) return null;
        const cached = await loadNutritionOfflineCache(activeUserId);
        if (cached.templates.length === 0) return null;
        const filtered =
          filterMode === "favorites"
            ? cached.templates.filter((t) => t.isFavorite)
            : cached.templates;
        return {
          templates: filtered,
          total: filtered.length,
          page: 1,
          limit: 50,
          totalPages: 1,
          isCachedFallback: true,
        };
      };

      if (!isOnline) {
        const fallback = await readCached();
        if (fallback) return fallback;
        return {
          templates: [],
          total: 0,
          page: 1,
          limit: 50,
          totalPages: 1,
          isCachedFallback: true,
        };
      }

      try {
        const res = await listMealTemplates({
          favoritesOnly: filterMode === "favorites",
          limit: 50,
        });
        if (activeUserId && filterMode === "all") {
          await cacheTemplatesForUser(activeUserId, res.templates).catch(() => undefined);
        }
        return { ...res, isCachedFallback: false };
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

  const favoriteMutation = useMutation({
    mutationFn: ({ id, isFavorite }: { id: string; isFavorite: boolean }) =>
      setMealTemplateFavorite(id, isFavorite),
    onMutate: ({ id }) => {
      setTogglingIds((prev) => ({ ...prev, [id]: true }));
    },
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ["nutrition", "meal-templates"] });
      toast.success(updated.isFavorite ? "Added to favorites" : "Removed from favorites", {
        id: "meal-template-fav",
        duration: 1800,
      });
    },
    onError: (err) => {
      toast.error(getErrorMessage(err));
    },
    onSettled: (_data, _err, variables) => {
      setTogglingIds((prev) => {
        const next = { ...prev };
        delete next[variables.id];
        return next;
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: deleteMealTemplate,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["nutrition", "meal-templates"] });
      toast.success("Template deleted. Past food logs remain unchanged.");
    },
    onError: (err) => {
      toast.error(getErrorMessage(err));
    },
  });

  const templates = data?.templates ?? [];

  const handleToggleFavorite = (template: MealTemplate) => {
    if (!isOnline) {
      toast.error("Connect to the internet to update favorites.");
      return;
    }
    if (togglingIds[template.id]) return;
    favoriteMutation.mutate({ id: template.id, isFavorite: !template.isFavorite });
  };

  const handleDelete = (template: MealTemplate) => {
    if (!isOnline) {
      toast.error("Connect to the internet to delete templates.");
      return;
    }
    if (deleteMutation.isPending) return;
    if (
      typeof window !== "undefined" &&
      !window.confirm(`Delete "${template.name}"? Past nutrition logs will not be affected.`)
    ) {
      return;
    }
    deleteMutation.mutate(template.id);
  };

  return (
    <section
      aria-labelledby="saved-meal-templates-heading"
      data-testid="saved-meal-templates-section"
      className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-2xl p-4 sm:p-5 shadow-sm space-y-4 min-w-0"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 min-w-0">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <Bookmark size={18} className="text-cyan-600 shrink-0" aria-hidden="true" />
            <h2
              id="saved-meal-templates-heading"
              className="text-sm sm:text-base font-bold text-[#111827] uppercase tracking-wide break-words"
            >
              Saved Meals
            </h2>
          </div>
          <p className="text-xs text-[#6B7280] mt-1 break-words leading-snug">
            Reuse favorite meal combinations without changing past logs.
          </p>
        </div>

        <button
          type="button"
          data-testid="create-meal-template-button"
          disabled={!isOnline}
          onClick={onCreateNew}
          className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-cyan-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-cyan-700 transition disabled:opacity-50"
        >
          <Plus size={16} aria-hidden="true" />
          New Template
        </button>
      </div>

      {(!isOnline || data?.isCachedFallback) && (
        <div
          data-testid="templates-offline-notice"
          role="status"
          className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900"
        >
          <WifiOff size={15} className="mt-0.5 shrink-0 text-amber-700" aria-hidden="true" />
          <p className="min-w-0 break-words leading-snug">
            Showing cached templates offline. You can preview and queue meals locally to sync later; creating, editing, deleting, and favoriting require an internet connection.
          </p>
        </div>
      )}

      {/* All / Favorites Filter */}
      <div
        role="group"
        aria-label="Filter saved meal templates"
        className="flex flex-wrap gap-2"
      >
        <button
          type="button"
          data-testid="templates-filter-all"
          aria-pressed={filterMode === "all"}
          onClick={() => setFilterMode("all")}
          className={`min-h-[44px] rounded-xl border px-3.5 py-1.5 text-xs font-bold transition ${
            filterMode === "all"
              ? "bg-[#111827] border-[#111827] text-white"
              : "bg-[#F7F8FA] border-[#E5E7EB] text-[#374151] hover:bg-[#F1F3F5]"
          }`}
        >
          All Saved
        </button>
        <button
          type="button"
          data-testid="templates-filter-favorites"
          aria-pressed={filterMode === "favorites"}
          onClick={() => setFilterMode("favorites")}
          className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3.5 py-1.5 text-xs font-bold transition ${
            filterMode === "favorites"
              ? "bg-amber-500 border-amber-500 text-white"
              : "bg-[#F7F8FA] border-[#E5E7EB] text-[#374151] hover:bg-[#F1F3F5]"
          }`}
        >
          <Star size={14} className={filterMode === "favorites" ? "fill-current" : ""} aria-hidden="true" />
          Favorites
        </button>
      </div>

      {isLoading ? (
        <div className="space-y-3" aria-label="Loading saved meal templates">
          {[1, 2].map((i) => (
            <div
              key={i}
              className="rounded-xl border border-[#E5E7EB] bg-[#F7F8FA] p-4 animate-pulse min-h-[84px]"
            />
          ))}
        </div>
      ) : isError ? (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-center space-y-2">
          <AlertTriangle size={20} className="mx-auto text-red-500" aria-hidden="true" />
          <p className="text-xs font-medium text-red-800 break-words">
            Unable to load saved meal templates right now. You can still log foods normally.
          </p>
          <button
            type="button"
            onClick={() => void refetch()}
            className="min-h-[44px] rounded-xl border border-[#E5E7EB] bg-white px-4 py-2 text-xs font-bold text-[#111827] hover:bg-[#F1F3F5]"
          >
            Try Again
          </button>
        </div>
      ) : templates.length === 0 ? (
        <div
          data-testid="meal-templates-empty"
          className="rounded-xl border border-dashed border-[#D1D5DB] bg-[#F7F8FA] p-5 text-center space-y-1.5"
        >
          <p className="text-sm font-bold text-[#111827]">
            {filterMode === "favorites" ? "No favorite meals yet" : "No saved meal templates yet"}
          </p>
          <p className="text-xs text-[#6B7280] break-words">
            {filterMode === "favorites"
              ? "Tap the star on any saved meal template to pin it here."
              : "Save your go-to meals (like Post-workout meal) for one-tap logging."}
          </p>
        </div>
      ) : (
        <div className="grid gap-3 min-w-0">
          {templates.map((template) => {
            const isToggling = Boolean(togglingIds[template.id]);
            return (
              <article
                key={template.id}
                data-testid={`meal-template-card-${template.id}`}
                className="rounded-xl border border-[#E5E7EB] bg-[#F7F8FA] p-3.5 sm:p-4 space-y-3 min-w-0"
              >
                <div className="flex flex-wrap items-start justify-between gap-2 min-w-0">
                  <div className="min-w-0 flex-1 basis-[10rem]">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h3 className="text-sm sm:text-base font-bold text-[#111827] break-words [overflow-wrap:anywhere] leading-snug">
                        {template.name}
                      </h3>
                      <span className="rounded-full border border-[#E5E7EB] bg-white px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#4B5563] shrink-0">
                        {MEAL_CATEGORY_LABELS[template.category]}
                      </span>
                    </div>
                    <p className="text-xs text-[#6B7280] mt-1 break-words [overflow-wrap:anywhere] leading-snug">
                      {template.items.map((item) => `${item.foodName} (${item.quantity} ${item.unit})`).join(", ")}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1 shrink-0">
                    <button
                      type="button"
                      data-testid={`favorite-template-${template.id}`}
                      aria-label={
                        template.isFavorite
                          ? `Remove ${template.name} from favorites`
                          : `Add ${template.name} to favorites`
                      }
                      aria-pressed={template.isFavorite}
                      disabled={isToggling || !isOnline}
                      onClick={() => handleToggleFavorite(template)}
                      className={`min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border transition disabled:opacity-50 ${
                        template.isFavorite
                          ? "bg-amber-50 border-amber-300 text-amber-500"
                          : "bg-white border-[#E5E7EB] text-[#6B7280] hover:text-amber-500"
                      }`}
                    >
                      <Star
                        size={18}
                        className={template.isFavorite ? "fill-current" : ""}
                        aria-hidden="true"
                      />
                    </button>
                    <button
                      type="button"
                      data-testid={`edit-template-${template.id}`}
                      aria-label={`Edit ${template.name}`}
                      disabled={!isOnline}
                      onClick={() => onEditTemplate(template)}
                      className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-[#E5E7EB] bg-white text-[#6B7280] hover:text-cyan-600 transition disabled:opacity-50"
                    >
                      <Edit2 size={16} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      data-testid={`delete-template-${template.id}`}
                      aria-label={`Delete ${template.name}`}
                      disabled={!isOnline || deleteMutation.isPending}
                      onClick={() => handleDelete(template)}
                      className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-[#E5E7EB] bg-white text-[#6B7280] hover:text-red-500 hover:bg-red-50 transition disabled:opacity-50"
                    >
                      <Trash2 size={16} aria-hidden="true" />
                    </button>
                  </div>
                </div>

                {template.unavailableCount > 0 ? (
                  <div
                    data-testid={`template-unavailable-${template.id}`}
                    className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900"
                  >
                    <AlertTriangle size={14} className="mt-0.5 shrink-0 text-amber-700" aria-hidden="true" />
                    <p className="min-w-0 break-words leading-snug">
                      Nutrition unknown for {template.unavailableCount}{" "}
                      {template.unavailableCount === 1 ? "item" : "items"} (catalog item missing or unit incompatible).
                      {template.knownTotals.calories > 0 &&
                        ` Known subtotal: ${template.knownTotals.calories} kcal.`}
                    </p>
                  </div>
                ) : template.totals ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#E5E7EB] text-xs font-bold">
                    <span className="rounded-lg bg-white border border-[#E5E7EB] px-2.5 py-1 text-[#111827] tabular-nums">
                      {template.totals.calories} kcal
                    </span>
                    <div className="flex flex-wrap gap-2.5 tabular-nums">
                      <span className="text-cyan-700">P {template.totals.protein}g</span>
                      <span className="text-blue-700">C {template.totals.carbs}g</span>
                      <span className="text-orange-600">F {template.totals.fat}g</span>
                    </div>
                  </div>
                ) : null}

                <button
                  type="button"
                  data-testid={`quick-log-template-${template.id}`}
                  onClick={() => onQuickLogTemplate(template)}
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-white border border-cyan-200 px-3 py-2 text-xs font-bold text-cyan-800 hover:bg-cyan-50 transition"
                >
                  <Zap size={14} aria-hidden="true" />
                  {isOnline ? "Preview & Log" : "Preview & Save Offline"}
                </button>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
