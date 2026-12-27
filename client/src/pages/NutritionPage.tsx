import React, { useState, useId, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { ChevronLeft, ChevronRight, PieChart, Search, Edit2, Trash2, Plus, Info, AlertTriangle, Target, Activity, CheckCircle2, Clock, BookmarkPlus, WifiOff } from "lucide-react";
import {
  getNutritionEntries,
  getTodayOverview,
  createNutritionEntry,
  updateNutritionEntry,
  deleteNutritionEntry,
  searchFoods,
  updateDayTrackingStatus
} from "../services/nutrition.service";
import { getErrorMessage } from "../services/api";
import { getLocalDateString, shiftDateString, formatFriendlyDateLabel } from "../utils/date";
import { syncNutritionCachesAfterEntryMutation } from "../utils/nutritionCache";
import {
  buildEditableItemsFromRecentMeal,
  buildEditableItemsFromTemplate,
  buildEditorInitialFromEntry,
  buildEditorInitialFromRecentMeal,
  buildEditorInitialFromTemplate,
  generateClientRequestId,
  resolveSubmissionClientRequestId,
} from "../utils/mealTemplates";
import { nutritionFoodToCatalogSnapshot } from "../utils/foodCatalogFingerprint";
import {
  enqueueCreateNutritionEntry,
  getNutritionOutboxSnapshot,
  isTransientNutritionNetworkError,
} from "../lib/nutritionOutbox";
import {
  cacheDayNutritionForUser,
  cacheFoodsForUser,
  loadNutritionOfflineCache,
  searchCachedFoodsForUser,
} from "../lib/nutritionOfflineCache";
import { useOnlineStatus } from "../hooks/useOnlineStatus";
import NaturalLanguageLogger from "../components/nutrition/NaturalLanguageLogger";
import MealImageLogger from "../components/nutrition/MealImageLogger";
import NutritionTrendsChart from "../components/nutrition/NutritionTrendsChart";
import SavedMealTemplatesSection from "../components/nutrition/SavedMealTemplatesSection";
import RecentMealsSection from "../components/nutrition/RecentMealsSection";
import MealTemplateEditor from "../components/nutrition/MealTemplateEditor";
import MealQuickLogModal from "../components/nutrition/MealQuickLogModal";
import NutritionOutboxPanel from "../components/nutrition/NutritionOutboxPanel";
import NutritionConflictReviewModal from "../components/nutrition/NutritionConflictReviewModal";
import { NutritionAnalysisSection } from "../components/dashboard/NutritionAnalysisSection";
import type { CreateNutritionEntryRequest, NutritionEntry, NutritionFood, NutritionTrackingStatus, UpdateNutritionEntryRequest } from "../types";
import {
  MEAL_CATEGORIES,
  MEAL_CATEGORY_LABELS,
  type EditableMealItem,
  type MealCategory,
  type MealTemplateEditorInitial,
} from "../types/mealTemplate.types";
import type { NutritionOutboxRecord } from "../types/nutritionOutbox.types";

function isNavigatorOnline(): boolean {
  return typeof navigator === "undefined" || typeof navigator.onLine !== "boolean"
    ? true
    : navigator.onLine;
}

function NutritionOfflineBanner() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;
  return (
    <div
      data-testid="nutrition-offline-banner"
      role="status"
      className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs sm:text-sm text-amber-900"
    >
      <WifiOff size={16} className="mt-0.5 shrink-0 text-amber-700" aria-hidden="true" />
      <p className="min-w-0 break-words leading-snug">
        You are offline — showing cached data. Individual foods and cached meal templates can still be saved locally and will sync automatically when you reconnect.
      </p>
    </div>
  );
}

function OfflineFoodSearchHint({ hasResults }: { hasResults: boolean }) {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;
  return (
    <div className="border-b border-[#E5E7EB] bg-amber-50 px-4 py-2 text-[11px] font-semibold text-amber-900">
      {hasResults
        ? "Offline — searching cached foods only."
        : "Food unavailable offline. Only previously cached foods can be selected without internet."}
    </div>
  );
}

function OfflineImageNote() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;
  return (
    <p
      data-testid="meal-image-offline-note"
      className="mb-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-semibold text-amber-900"
    >
      AI meal image recognition requires an internet connection.
    </p>
  );
}

function MacroBar({ label, consumed, target, color }: { label: string, consumed: number, target?: number, color: string }) {
  const percentage = target && target > 0 ? Math.min(100, Math.round((consumed / target) * 100)) : 0;
  return (
    <div>
      <div className="flex justify-between text-sm font-medium mb-1.5">
        <span className="text-[#111827]">{label}</span>
        <span className="text-[#6B7280]">
          <span className="text-[#111827] font-bold">{consumed}g</span>
          {target && target > 0 ? ` / ${target}g` : ''}
        </span>
      </div>
      <div className="h-2 w-full bg-[#F1F3F5] rounded-full overflow-hidden">
        {target && target > 0 ? (
          <div className={`h-full ${color} rounded-full transition-all duration-500`} style={{ width: `${percentage}%` }} />
        ) : (
          <div className={`h-full ${color} opacity-30 rounded-full transition-all duration-500`} style={{ width: '100%' }} />
        )}
      </div>
    </div>
  );
}

export default function NutritionPage() {
  const [date, setDate] = useState(() => getLocalDateString());
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<NutritionEntry | null>(null);
  const [templateEditorInitial, setTemplateEditorInitial] =
    useState<MealTemplateEditorInitial | null>(null);
  const [quickLogTarget, setQuickLogTarget] = useState<{
    title: string;
    mealCategory?: MealCategory | null;
    items: EditableMealItem[];
  } | null>(null);
  const [reviewingOutboxItem, setReviewingOutboxItem] = useState<NutritionOutboxRecord | null>(null);
  const [isQueueingOffline, setIsQueueingOffline] = useState(false);
  const [manualClientRequestId, setManualClientRequestId] = useState(() => generateClientRequestId());
  const lastManualSignatureRef = useRef<string | null>(null);

  const foodNameId = useId();
  const quantityId = useId();
  const unitId = useId();
  const mealCategoryId = useId();

  // Form state
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedFood, setSelectedFood] = useState<NutritionFood | null>(null);
  const [quantity, setQuantity] = useState(100);
  const [unit, setUnit] = useState("g");
  const [mealCategory, setMealCategory] = useState<MealCategory | "">("");
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [quantityError, setQuantityError] = useState("");

  const isMeasurementUnit = (u: string) => {
    return ['g', 'kg', 'ml', 'l', 'oz', 'lb', 'cup', 'cups', 'tbsp', 'tsp', 'fl oz'].includes(u.toLowerCase());
  };

  const queryClient = useQueryClient();

  const { data: overview, isLoading: loadingOverview, isError: errorOverview, refetch: refetchOverview } = useQuery({
    queryKey: ["nutrition", "today-overview", date],
    networkMode: "always",
    queryFn: async () => {
      const userId = getNutritionOutboxSnapshot().userId;
      if (!isNavigatorOnline() && userId) {
        const cached = await loadNutritionOfflineCache(userId);
        if (cached.days[date]?.overview) return cached.days[date].overview!;
      }
      try {
        const res = await getTodayOverview(date);
        if (userId) {
          void cacheDayNutritionForUser(userId, date, { overview: res });
        }
        return res;
      } catch (err) {
        if (isTransientNutritionNetworkError(err) && userId) {
          const cached = await loadNutritionOfflineCache(userId);
          if (cached.days[date]?.overview) return cached.days[date].overview!;
        }
        throw err;
      }
    },
  });

  const { data: entries, isLoading: loadingEntries, isError: errorEntries, refetch: refetchEntries } = useQuery({
    queryKey: ["nutrition", "entries", date],
    networkMode: "always",
    queryFn: async () => {
      const userId = getNutritionOutboxSnapshot().userId;
      if (!isNavigatorOnline() && userId) {
        const cached = await loadNutritionOfflineCache(userId);
        if (cached.days[date]?.entries) return cached.days[date].entries!;
        return [];
      }
      try {
        const res = await getNutritionEntries(date);
        if (userId) {
          void cacheDayNutritionForUser(userId, date, { entries: res });
        }
        return res;
      } catch (err) {
        if (isTransientNutritionNetworkError(err) && userId) {
          const cached = await loadNutritionOfflineCache(userId);
          if (cached.days[date]?.entries) return cached.days[date].entries!;
        }
        throw err;
      }
    },
  });

  const { data: foodResults, isError: foodSearchIsError, error: foodSearchError } = useQuery({
    queryKey: ["nutrition", "foods", "search", searchQuery],
    networkMode: "always",
    queryFn: async () => {
      const userId = getNutritionOutboxSnapshot().userId;
      if (!isNavigatorOnline()) {
        return userId ? searchCachedFoodsForUser(userId, searchQuery) : [];
      }
      try {
        const results = await searchFoods(searchQuery);
        if (userId && results.length > 0) {
          void cacheFoodsForUser(userId, results);
        }
        return results;
      } catch (err) {
        if (isTransientNutritionNetworkError(err) && userId) {
          return searchCachedFoodsForUser(userId, searchQuery);
        }
        throw err;
      }
    },
    enabled: searchQuery.trim().length > 0 && isDropdownOpen,
    retry: 0,
  });

  const enqueueManualOffline = async (
    payload: CreateNutritionEntryRequest,
    previewMacros: { calories: number; protein: number; carbs: number; fat: number } | null,
    initialError?: unknown
  ) => {
    const userId = getNutritionOutboxSnapshot().userId;
    if (!userId) {
      toast.error("Sign in online once before saving entries offline.");
      return;
    }
    setIsQueueingOffline(true);
    try {
      const queued = await enqueueCreateNutritionEntry({
        userId,
        date: payload.date,
        ...(payload.clientRequestId ? { clientRequestId: payload.clientRequestId } : {}),
        ...(initialError !== undefined ? { initialError } : {}),
        item: {
          ...(payload.foodId ? { foodId: payload.foodId } : {}),
          foodName: payload.foodName,
          quantity: payload.quantity,
          unit: payload.unit,
          ...(payload.mealCategory ? { mealCategory: payload.mealCategory } : {}),
          ...(payload.catalogSnapshot ? { catalogSnapshot: payload.catalogSnapshot } : {}),
          previewMacros,
        },
      });
      if (queued.status === "needs_review") {
        toast.error(
          "Server returned an invalid response. Please review this entry before retrying."
        );
      } else if (queued.status === "retry_wait") {
        toast.success("Saved locally — retry scheduled automatically");
      } else {
        toast.success("Saved locally — waiting for network");
      }
      resetForm();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save entry offline.");
    } finally {
      setIsQueueingOffline(false);
    }
  };

  const addMutation = useMutation({
    mutationFn: (payload: CreateNutritionEntryRequest) => createNutritionEntry(payload),
    onSuccess: (created) => {
      toast.success("Entry logged!");
      syncNutritionCachesAfterEntryMutation(queryClient, [created?.date || date]);
      resetForm();
    },
    onError: (err, variables) => {
      if (isTransientNutritionNetworkError(err) && getNutritionOutboxSnapshot().userId) {
        void enqueueManualOffline(variables, preview, err);
        return;
      }
      toast.error(getErrorMessage(err));
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: UpdateNutritionEntryRequest }) => updateNutritionEntry(id, data),
    onSuccess: (updated) => {
      toast.success("Entry updated!");
      const dates = updated?.date ? [date, updated.date] : [date];
      syncNutritionCachesAfterEntryMutation(queryClient, dates);
      resetForm();
    },
    onError: (err) => {
      toast.error(getErrorMessage(err));
    },
  });

  const deleteMutation = useMutation({
    mutationFn: deleteNutritionEntry,
    onSuccess: () => {
      toast.success("Entry deleted");
      syncNutritionCachesAfterEntryMutation(queryClient, [date]);
    },
    onError: (err) => {
      toast.error(getErrorMessage(err));
    },
  });

  const dayStatusMutation = useMutation({
    mutationFn: ({ targetDate, trackingStatus }: { targetDate: string; trackingStatus: NutritionTrackingStatus }) =>
      updateDayTrackingStatus(targetDate, trackingStatus),
    onSuccess: (res) => {
      toast.success(
        res.trackingStatus === "complete"
          ? "Day marked complete for AI evaluation."
          : res.trackingStatus === "partial"
            ? "Day marked as partial / still logging."
            : "Day tracking status cleared."
      );
      queryClient.invalidateQueries({ queryKey: ["nutrition"] });
      queryClient.invalidateQueries({ queryKey: ["dailySummary"] });
      queryClient.invalidateQueries({ queryKey: ["nutrition-analysis"] });
      queryClient.invalidateQueries({ queryKey: ["ai-coaching"] });
      queryClient.invalidateQueries({ queryKey: ["insight"] });
    },
    onError: (err) => {
      toast.error(getErrorMessage(err));
    },
  });

  const resetForm = () => {
    setSearchQuery("");
    setSelectedFood(null);
    setQuantity(100);
    setUnit("g");
    setMealCategory("");
    setEditingEntry(null);
    setIsFormOpen(false);
    setIsDropdownOpen(false);
    setQuantityError("");
    setManualClientRequestId(generateClientRequestId());
    lastManualSignatureRef.current = null;
  };

  const handleEdit = (entry: NutritionEntry) => {
    setEditingEntry(entry);
    setSearchQuery(entry.foodName);
    setSelectedFood(null);
    setQuantity(entry.quantity);
    setUnit(entry.unit);
    setMealCategory(entry.mealCategory ?? "");
    setIsFormOpen(true);
    setIsDropdownOpen(false);
    setQuantityError("");
  };

  const handleSelectFood = (food: NutritionFood) => {
    setSelectedFood(food);
    setSearchQuery(food.name);

    if (food.servings && food.servings.length > 0) {
      setUnit(food.servings[0].unit);
      setQuantity(food.servings[0].quantity || 1);
    } else {
      setUnit(food.baseUnit);
      setQuantity(food.baseQuantity);
    }
    setIsDropdownOpen(false);
    setQuantityError("");
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) {
      toast.error("Please enter a food name.");
      return;
    }
    if (!unit.trim()) {
      toast.error("Please specify a unit.");
      return;
    }
    if (!Number.isFinite(quantity) || quantity <= 0) {
      setQuantityError("Quantity must be greater than 0.");
      return;
    }
    if (!isMeasurementUnit(unit) && !Number.isInteger(quantity)) {
      setQuantityError(`Quantity for "${unit}" must be a whole number.`);
      return;
    }
    setQuantityError("");

    const data: CreateNutritionEntryRequest = {
      date,
      foodName: searchQuery.trim(),
      quantity,
      unit: unit.trim(),
      ...(mealCategory ? { mealCategory } : {}),
    };

    if (editingEntry) {
      updateMutation.mutate({
        id: editingEntry._id,
        data: {
          date: data.date,
          foodName: data.foodName,
          quantity: data.quantity,
          unit: data.unit,
        },
      });
    } else {
      const catalogSnapshot = selectedFood
        ? nutritionFoodToCatalogSnapshot(selectedFood)
        : undefined;
      const nextSignature = JSON.stringify({
        date: data.date,
        foodId: selectedFood?._id ?? null,
        foodName: data.foodName,
        quantity: data.quantity,
        unit: data.unit,
        mealCategory: data.mealCategory ?? null,
        fingerprint: catalogSnapshot?.fingerprint ?? null,
      });
      const resolvedId = resolveSubmissionClientRequestId({
        currentId: manualClientRequestId,
        previousSignature: lastManualSignatureRef.current,
        nextSignature,
      });
      lastManualSignatureRef.current = resolvedId.nextSignature;
      if (resolvedId.rotated) {
        setManualClientRequestId(resolvedId.clientRequestId);
      }

      const createPayload: CreateNutritionEntryRequest = {
        ...data,
        ...(selectedFood?._id ? { foodId: selectedFood._id } : {}),
        ...(catalogSnapshot ? { catalogSnapshot } : {}),
        clientRequestId: resolvedId.clientRequestId,
      };
      if (!isNavigatorOnline()) {
        void enqueueManualOffline(createPayload, preview);
        return;
      }
      addMutation.mutate(createPayload);
    }
  };

  const changeDate = (offset: number) => {
    setDate((prev) => shiftDateString(prev, offset));
  };

  const analysisDateObj = (() => {
    const [y, m, d] = date.split("-").map(Number);
    return y && m && d ? new Date(y, m - 1, d) : new Date();
  })();

  // Local Macro Preview Calculation
  let preview: { calories: number; protein: number; carbs: number; fat: number } | null = null;
  if (selectedFood && quantity > 0) {
    let multiplier = 0;
    if (isMeasurementUnit(unit)) {
      multiplier = quantity / selectedFood.baseQuantity;
    } else {
      const serving = selectedFood.servings?.find(s => s.unit.toLowerCase() === unit.toLowerCase());
      if (serving) {
        multiplier = (quantity / serving.quantity) * (serving.equivalent / selectedFood.baseQuantity);
      }
    }

    if (multiplier > 0) {
      preview = {
        calories: Math.round(selectedFood.calories * multiplier),
        protein: Math.round(selectedFood.protein * multiplier * 10) / 10,
        carbs: Math.round(selectedFood.carbs * multiplier * 10) / 10,
        fat: Math.round(selectedFood.fat * multiplier * 10) / 10,
      };
    }
  }

  // Derived values for presentation
  const consumedCals = overview?.nutrition?.calories || 0;
  const targetCals = overview?.targets?.calories || 0;
  const trackingStatus: NutritionTrackingStatus = overview?.trackingStatus ?? "unknown";
  const isDayComplete =
    typeof overview?.isDayComplete === "boolean"
      ? overview.isDayComplete
      : trackingStatus === "complete";

  // React #310 Safety: Loading & Error states happen AFTER all hooks.
  return (
    <div className="mx-auto max-w-7xl space-y-6 sm:space-y-8 pb-12">
      {/* Header */}
      <header className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#111827] uppercase tracking-wide">Nutrition</h1>
          <p className="text-sm font-medium text-[#6B7280] mt-1">
            Track your daily fuel
          </p>
        </div>

        {/* Date Navigation */}
        <div className="flex items-center justify-between gap-1 bg-[#FFFFFF] border border-[#E5E7EB] rounded-xl p-1 shadow-sm w-full sm:w-fit max-w-full">
          <button
            type="button"
            onClick={() => changeDate(-1)}
            aria-label="Previous day"
            className="p-2 min-h-[44px] min-w-[44px] shrink-0 flex items-center justify-center text-[#6B7280] hover:text-[#111827] transition hover:bg-[#F1F3F5] rounded-lg"
          >
            <ChevronLeft size={20} />
          </button>
          <div className="px-2 sm:px-4 py-1 font-bold text-[#111827] min-w-0 flex-1 text-center break-words leading-snug">
            {formatFriendlyDateLabel(date)}
          </div>
          <button
            type="button"
            onClick={() => changeDate(1)}
            aria-label="Next day"
            className="p-2 min-h-[44px] min-w-[44px] shrink-0 flex items-center justify-center text-[#6B7280] hover:text-[#111827] transition hover:bg-[#F1F3F5] rounded-lg"
          >
            <ChevronRight size={20} />
          </button>
        </div>
      </header>

      {/* Offline Status Banner */}
      <NutritionOfflineBanner />

      {/* Global Errors */}
      {(errorOverview || errorEntries) && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-center shadow-sm">
          <AlertTriangle className="mx-auto h-8 w-8 text-red-500 mb-3" />
          <h3 className="text-base font-bold text-[#111827] mb-2">Unable to load nutrition data</h3>
          <p className="text-sm text-[#6B7280] mb-5">
            There was a problem retrieving your daily summary.
          </p>
          <button
            onClick={() => { refetchOverview(); refetchEntries(); }}
            className="inline-flex items-center justify-center rounded-lg bg-[#FFFFFF] border border-[#E5E7EB] px-4 py-2 font-semibold text-[#111827] transition hover:bg-[#F1F3F5] shadow-sm min-h-[44px]"
          >
            Try Again
          </button>
        </div>
      )}

      {/* Main Layout */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">

        {/* Left Column - Summary & Meals */}
        <div className="md:col-span-7 lg:col-span-8 space-y-6 min-w-0">

          {/* Calorie & Macro Summary */}
          {loadingOverview ? (
            <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-2xl p-6 shadow-sm animate-pulse min-h-[160px]" />
          ) : overview ? (
            <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-2xl p-5 sm:p-6 shadow-sm flex flex-col sm:flex-row gap-6 sm:items-center">
              {/* Calorie Ring Area */}
              <div className="flex-1 min-w-0 w-full flex flex-col items-center sm:items-start text-center sm:text-left">
                <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 mb-2">
                  <Activity className="text-amber-500 shrink-0" size={20} />
                  <h3 className="text-sm font-bold text-[#111827] uppercase tracking-wide break-words">Calories (Est.)</h3>
                </div>
                <div className="flex flex-wrap items-baseline justify-center sm:justify-start gap-x-2 gap-y-1 mt-2 max-w-full">
                  <span className="text-3xl sm:text-4xl font-bold text-[#111827] break-words">{consumedCals.toLocaleString()}</span>
                  {targetCals > 0 && (
                    <span className="text-base sm:text-lg font-medium text-[#6B7280] break-words">/ {targetCals.toLocaleString()} kcal est.</span>
                  )}
                </div>
                {targetCals > 0 && (
                  <div className="mt-3 text-xs sm:text-sm font-bold text-amber-600 bg-amber-50 px-3 py-1.5 rounded-2xl sm:rounded-full inline-flex flex-wrap items-center justify-center gap-1.5 border border-amber-100 max-w-full text-center leading-snug">
                    <Target size={14} className="shrink-0" />
                    <span>{Math.max(0, targetCals - consumedCals).toLocaleString()} kcal remaining (est.)</span>
                  </div>
                )}
              </div>

              {/* Macros Area */}
              <div className="flex-1 min-w-0 w-full border-t sm:border-t-0 sm:border-l border-[#E5E7EB] pt-5 sm:pt-0 sm:pl-6 space-y-4">
                <MacroBar label="Protein" consumed={overview.nutrition.protein} target={overview.targets?.protein} color="bg-cyan-500" />
                <MacroBar label="Carbs" consumed={overview.nutrition.carbs} color="bg-blue-500" />
                <MacroBar label="Fat" consumed={overview.nutrition.fat} color="bg-orange-500" />
              </div>
            </div>
          ) : null}

          {overview && (
            <div
              data-testid="nutrition-completeness-card"
              className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-2xl p-4 sm:p-5 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="space-y-1 min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  {isDayComplete ? (
                    <CheckCircle2 size={18} className="text-emerald-600 shrink-0" />
                  ) : (
                    <Clock size={18} className="text-amber-600 shrink-0" />
                  )}
                  <span
                    data-testid="nutrition-tracking-badge"
                    className={`text-xs font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full break-words max-w-full ${
                      isDayComplete
                        ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                        : "bg-amber-50 text-amber-800 border border-amber-200"
                    }`}
                  >
                    {isDayComplete
                      ? "Day Confirmed Complete"
                      : trackingStatus === "partial"
                        ? "Partial Log (Still Logging)"
                        : "Completeness Unconfirmed"}
                  </span>
                </div>
                <p className="text-xs sm:text-sm text-[#4B5563] break-words">
                  {isDayComplete
                    ? "You marked all meals logged for this day. Logged foods and profile targets remain estimates."
                    : "AI treats logged calories as incomplete/unconfirmed until you confirm all meals for this day are logged."}
                </p>
              </div>
              <div className="flex flex-wrap gap-2 min-w-0">
                <button
                  type="button"
                  disabled={dayStatusMutation.isPending}
                  onClick={() => dayStatusMutation.mutate({ targetDate: date, trackingStatus: "complete" })}
                  aria-pressed={isDayComplete}
                  className={`min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-bold transition border text-center leading-snug ${
                    isDayComplete
                      ? "bg-emerald-600 text-white border-emerald-600"
                      : "bg-white text-[#111827] border-[#E5E7EB] hover:bg-[#F7F8FA]"
                  }`}
                >
                  Mark Day Complete
                </button>
                <button
                  type="button"
                  disabled={dayStatusMutation.isPending}
                  onClick={() => dayStatusMutation.mutate({ targetDate: date, trackingStatus: "partial" })}
                  aria-pressed={trackingStatus === "partial"}
                  className={`min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-bold transition border text-center leading-snug ${
                    trackingStatus === "partial"
                      ? "bg-amber-500 text-white border-amber-500"
                      : "bg-white text-[#374151] border-[#E5E7EB] hover:bg-[#F7F8FA]"
                  }`}
                >
                  Still Logging (Partial)
                </button>
              </div>
            </div>
          )}

          {/* Saved Meal Templates & Recent Meals */}
          <SavedMealTemplatesSection
            onCreateNew={() =>
              setTemplateEditorInitial({
                mode: "create",
                name: "",
                category: "other",
                isFavorite: false,
                items: [],
              })
            }
            onEditTemplate={(template) =>
              setTemplateEditorInitial(buildEditorInitialFromTemplate(template))
            }
            onQuickLogTemplate={(template) =>
              setQuickLogTarget({
                title: template.name,
                mealCategory: template.category,
                items: buildEditableItemsFromTemplate(template),
              })
            }
          />

          <RecentMealsSection
            onReuseMeal={(meal) =>
              setQuickLogTarget({
                title: meal.label,
                mealCategory: meal.mealCategory,
                items: buildEditableItemsFromRecentMeal(meal),
              })
            }
            onSaveAsTemplate={(meal) =>
              setTemplateEditorInitial(buildEditorInitialFromRecentMeal(meal))
            }
          />

          {/* Meals Section */}
          <div>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-bold text-[#111827] uppercase tracking-wide flex items-center gap-2">
                Today's Log
              </h2>
            </div>

            {/* Pending & Conflict Offline Entries */}
            <div className="mb-4">
              <NutritionOutboxPanel
                selectedDate={date}
                onReviewItem={(record) => setReviewingOutboxItem(record)}
              />
            </div>

            {/* Manual Entry Form */}
            {isFormOpen && (
              <form onSubmit={handleSubmit} className="mb-6 bg-[#FFFFFF] p-5 rounded-2xl border border-[#E5E7EB] shadow-sm relative overflow-visible z-20">
                <h3 className="text-base font-bold text-[#111827] mb-4">
                  {editingEntry ? "Edit Entry" : "Manual Log"}
                </h3>

                <div className="grid gap-4 sm:grid-cols-12 mb-5">
                  <div className="sm:col-span-6 relative">
                    <label htmlFor={foodNameId} className="block text-sm font-bold text-[#111827] mb-1.5">Food Name</label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                        <Search size={16} className="text-[#6B7280]" />
                      </div>
                      <input
                        id={foodNameId}
                        required
                        type="text"
                        value={searchQuery}
                        onChange={e => {
                          setSearchQuery(e.target.value);
                          setIsDropdownOpen(true);
                          setSelectedFood(null);
                        }}
                        onFocus={() => setIsDropdownOpen(true)}
                        className="w-full bg-[#F7F8FA] border border-[#E5E7EB] rounded-xl pl-10 pr-4 py-2.5 text-[#111827] font-medium focus:outline-none focus:border-cyan-500 focus:bg-[#FFFFFF] transition min-h-[44px]"
                        placeholder="Search database..."
                      />
                    </div>

                    {isDropdownOpen && searchQuery.trim().length > 0 && (foodResults || foodSearchIsError) && (
                      <div className="absolute z-50 mt-1 w-full bg-[#FFFFFF] border border-[#E5E7EB] rounded-xl shadow-xl overflow-hidden">
                        <OfflineFoodSearchHint hasResults={Boolean(foodResults && foodResults.length > 0)} />
                        {foodSearchIsError ? (
                          <div className="px-4 py-3 text-xs text-red-600 font-medium" role="alert">
                            {getErrorMessage(foodSearchError)}
                          </div>
                        ) : foodResults && foodResults.length > 0 ? (
                          <ul className="max-h-60 overflow-y-auto">
                            {foodResults.map((food, i) => (
                              <li key={food._id || i} className="border-b border-[#E5E7EB] last:border-0">
                                <button
                                  type="button"
                                  onClick={() => handleSelectFood(food)}
                                  className="w-full text-left px-4 py-3 hover:bg-[#F7F8FA] cursor-pointer text-[#111827] transition focus:outline-none focus:bg-[#F1F3F5]"
                                >
                                  <div className="font-bold">{food.name}</div>
                                  <div className="text-xs text-[#6B7280] font-medium mt-0.5">
                                    {food.calories} kcal / {food.baseQuantity}{food.baseUnit}
                                  </div>
                                </button>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <div className="px-4 py-4 text-sm text-[#6B7280] text-center font-medium">
                            {isNavigatorOnline() ? "No foods found." : "Food unavailable offline."}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="sm:col-span-3">
                    <label htmlFor={quantityId} className="block text-sm font-bold text-[#111827] mb-1.5">Quantity</label>
                    <input
                      id={quantityId}
                      required
                      type="number"
                      min="0.1"
                      step="any"
                      value={quantity}
                      onChange={e => setQuantity(parseFloat(e.target.value) || 0)}
                      className={`w-full bg-[#F7F8FA] border ${quantityError ? 'border-red-500' : 'border-[#E5E7EB]'} rounded-xl px-4 py-2.5 text-[#111827] font-medium focus:outline-none focus:border-cyan-500 focus:bg-[#FFFFFF] transition min-h-[44px]`}
                    />
                    {quantityError && <p className="text-red-600 text-xs mt-1 font-medium" role="alert">{quantityError}</p>}
                  </div>

                  <div className="sm:col-span-3">
                    <label htmlFor={unitId} className="block text-sm font-bold text-[#111827] mb-1.5">Unit</label>
                    <input
                      id={unitId}
                      required
                      type="text"
                      value={unit}
                      onChange={e => setUnit(e.target.value)}
                      className="w-full bg-[#F7F8FA] border border-[#E5E7EB] rounded-xl px-4 py-2.5 text-[#111827] font-medium focus:outline-none focus:border-cyan-500 focus:bg-[#FFFFFF] transition min-h-[44px]"
                      placeholder="e.g. g, piece"
                    />
                  </div>

                  {!editingEntry && (
                    <div className="sm:col-span-12">
                      <label htmlFor={mealCategoryId} className="block text-sm font-bold text-[#111827] mb-1.5">
                        Meal Category (Optional)
                      </label>
                      <select
                        id={mealCategoryId}
                        value={mealCategory}
                        onChange={(e) => setMealCategory(e.target.value as MealCategory | "")}
                        className="w-full sm:w-64 bg-[#F7F8FA] border border-[#E5E7EB] rounded-xl px-4 py-2.5 text-[#111827] font-medium focus:outline-none focus:border-cyan-500 focus:bg-[#FFFFFF] transition min-h-[44px]"
                      >
                        <option value="">Unspecified</option>
                        {MEAL_CATEGORIES.map((cat) => (
                          <option key={cat} value={cat}>
                            {MEAL_CATEGORY_LABELS[cat]}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>

                {preview && (
                  <div className="bg-[#F7F8FA] rounded-xl p-4 border border-[#E5E7EB] mb-5">
                    <h4 className="text-xs font-bold text-[#6B7280] uppercase tracking-wider mb-3 flex items-center gap-1.5">
                      <Info size={14} /> Nutrition Preview
                    </h4>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
                      <div>
                        <p className="text-xs text-[#6B7280] mb-1 font-medium">Calories</p>
                        <p className="text-base font-bold text-[#111827]">~{preview.calories}</p>
                      </div>
                      <div>
                        <p className="text-xs text-[#6B7280] mb-1 font-medium">Protein</p>
                        <p className="text-base font-bold text-cyan-600">~{preview.protein}g</p>
                      </div>
                      <div>
                        <p className="text-xs text-[#6B7280] mb-1 font-medium">Carbs</p>
                        <p className="text-base font-bold text-blue-600">~{preview.carbs}g</p>
                      </div>
                      <div>
                        <p className="text-xs text-[#6B7280] mb-1 font-medium">Fat</p>
                        <p className="text-base font-bold text-orange-500">~{preview.fat}g</p>
                      </div>
                    </div>
                  </div>
                )}

                <div className="flex flex-col-reverse sm:flex-row gap-3 justify-end pt-2">
                  <button type="button" onClick={resetForm} className="px-6 py-2.5 text-[#6B7280] hover:text-[#111827] font-bold rounded-xl hover:bg-[#F1F3F5] transition min-h-[44px]">
                    Cancel
                  </button>
                  <button
                    disabled={addMutation.isPending || updateMutation.isPending || isQueueingOffline || !!quantityError}
                    type="submit"
                    className="bg-cyan-600 hover:bg-cyan-700 text-white px-6 py-2.5 rounded-xl font-bold transition disabled:opacity-50 min-h-[44px] flex items-center justify-center min-w-[120px]"
                  >
                    {(addMutation.isPending || updateMutation.isPending || isQueueingOffline) ? (
                      <div className="w-5 h-5 border-2 border-white/20 border-t-white rounded-full animate-spin" />
                    ) : (editingEntry ? "Save Changes" : "Save Entry")}
                  </button>
                </div>
                {(addMutation.isError || updateMutation.isError) && (
                  <p className="text-red-600 text-sm mt-3 text-right font-medium" role="alert">
                    {getErrorMessage(addMutation.error || updateMutation.error)}
                  </p>
                )}
              </form>
            )}

            {/* Entries List */}
            {loadingEntries ? (
              <div className="space-y-4">
                {[1, 2, 3].map(i => (
                  <div key={i} className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-5 shadow-sm animate-pulse min-h-[100px]" />
                ))}
              </div>
            ) : entries && entries.length > 0 ? (
              <div className="grid gap-4">
                {entries.map(entry => (
                  <div key={entry._id} className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-2xl p-4 sm:p-5 shadow-sm transition hover:border-cyan-500 hover:shadow-md min-w-0">
                    <div className="flex flex-wrap justify-between items-start gap-2 mb-3">
                      <div className="min-w-0 flex-1 basis-[10rem] pr-2">
                        <h4 className="text-[#111827] font-bold text-lg leading-tight capitalize break-words [overflow-wrap:anywhere]">{entry.foodName}</h4>
                        <p className="text-[#6B7280] text-sm mt-1 font-medium break-words">{entry.quantity} {entry.unit}</p>
                      </div>
                      <div className="flex flex-wrap gap-2 shrink-0">
                        <button
                          type="button"
                          aria-label={`Save ${entry.foodName} as template`}
                          onClick={() =>
                            setTemplateEditorInitial(buildEditorInitialFromEntry(entry))
                          }
                          className="p-2 text-[#6B7280] hover:text-cyan-600 transition bg-[#F1F3F5] hover:bg-[#E5E7EB] rounded-lg min-h-[44px] min-w-[44px] flex items-center justify-center"
                        >
                          <BookmarkPlus size={18} />
                        </button>
                        <button aria-label="Edit entry" onClick={() => handleEdit(entry)} className="p-2 text-[#6B7280] hover:text-cyan-600 transition bg-[#F1F3F5] hover:bg-[#E5E7EB] rounded-lg min-h-[44px] min-w-[44px] flex items-center justify-center">
                          <Edit2 size={18} />
                        </button>
                        <button aria-label="Delete entry" onClick={() => deleteMutation.mutate(entry._id)} className="p-2 text-[#6B7280] hover:text-red-500 transition bg-[#F1F3F5] hover:bg-red-50 rounded-lg min-h-[44px] min-w-[44px] flex items-center justify-center">
                          <Trash2 size={18} />
                        </button>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between pt-3 border-t border-[#E5E7EB] gap-2">
                      <div className="text-[#111827] font-bold bg-[#F1F3F5] px-3 py-1 rounded-lg">
                        {entry.calories} kcal
                      </div>
                      <div className="flex flex-wrap gap-3 text-sm font-bold">
                        <span className="text-cyan-600">P {entry.protein}g</span>
                        <span className="text-blue-600">C {entry.carbs}g</span>
                        <span className="text-orange-500">F {entry.fat}g</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-center py-12 px-6 bg-[#FFFFFF] border border-[#E5E7EB] rounded-2xl shadow-sm">
                <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-[#F1F3F5] mb-4">
                  <PieChart className="text-[#6B7280]" size={32} />
                </div>
                <h3 className="text-lg font-bold text-[#111827] mb-2 uppercase tracking-wide">No food logged yet</h3>
                <p className="text-[#6B7280] max-w-sm mx-auto font-medium text-sm">
                  Start tracking your nutrition to hit your daily goals and optimize your performance.
                </p>
              </div>
            )}
          </div>
        {/* Historical Trends */}
            <div className="pt-2">
              <NutritionTrendsChart />
            </div>
          </div>

          {/* Right Column - Quick Log & Goals */}
        <div className="md:col-span-5 lg:col-span-4 space-y-6 md:sticky md:top-6 min-w-0">
          <NaturalLanguageLogger date={date} />
          <div>
            <OfflineImageNote />
            <MealImageLogger date={date} />
          </div>

          {!isFormOpen && (
            <button
              onClick={() => setIsFormOpen(true)}
              className="w-full flex items-center justify-center gap-2 bg-[#FFFFFF] hover:bg-[#F7F8FA] border border-[#E5E7EB] text-[#111827] px-6 py-4 rounded-2xl font-bold transition shadow-sm min-h-[44px] text-base"
            >
              <Plus size={20} />
              Log Manually
            </button>
          )}

          {/* Goals/Insights Box if we want one */}
          {targetCals > 0 && overview?.progress && (
             <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-2xl p-5 sm:p-6 shadow-sm">
               <h3 className="text-sm font-bold text-[#111827] uppercase tracking-wide mb-3 flex items-center gap-2">
                 <Target className="text-cyan-600" size={16} /> Daily Goal Status
               </h3>
               <p className="text-sm text-[#6B7280] font-medium leading-relaxed">
                 You have consumed <span className="text-[#111827] font-bold">{overview.progress.caloriesPercent}%</span> of your estimated calorie target, and <span className="text-[#111827] font-bold">{overview.progress.proteinPercent}%</span> of your estimated daily protein target.
               </p>
             </div>
          )}
          {/* AI Nutrition Analysis */}
          <NutritionAnalysisSection date={analysisDateObj} />
        </div>
      </div>

      {templateEditorInitial && (
        <MealTemplateEditor
          initial={templateEditorInitial}
          onClose={() => setTemplateEditorInitial(null)}
        />
      )}

      {quickLogTarget && (
        <MealQuickLogModal
          title={quickLogTarget.title}
          date={date}
          mealCategory={quickLogTarget.mealCategory}
          initialItems={quickLogTarget.items}
          onClose={() => setQuickLogTarget(null)}
        />
      )}

      {reviewingOutboxItem && (
        <NutritionConflictReviewModal
          record={reviewingOutboxItem}
          onClose={() => setReviewingOutboxItem(null)}
        />
      )}
    </div>
  );
}
