import { useState } from "react";
import toast from "react-hot-toast";
import { AlertTriangle, Check, Search, Trash2, X } from "lucide-react";
import { searchFoods } from "../../services/nutrition.service";
import { searchCachedFoodsForUser } from "../../lib/nutritionOfflineCache";
import {
  discardOutboxItem,
  resolveAndResubmitOutboxItem,
} from "../../lib/nutritionOutbox";
import {
  candidateFoodToCatalogSnapshot,
  nutritionFoodToCatalogSnapshot,
} from "../../utils/foodCatalogFingerprint";
import {
  computeCandidateMacroPreview,
  getSupportedUnitsForCandidate,
} from "../../utils/nutritionPreview";
import { useBackOverlay } from "../../hooks/useBackOverlay";
import { useOnlineStatus } from "../../hooks/useOnlineStatus";
import type { MealImageFoodCandidate, NutritionFood } from "../../types";
import type {
  CatalogSnapshotPayload,
  NutritionOutboxRecord,
  OutboxConflictDetail,
} from "../../types/nutritionOutbox.types";

interface ReviewItemState {
  key: string;
  foodId?: string;
  foodName: string;
  quantity: number;
  unit: string;
  catalogSnapshot?: CatalogSnapshotPayload;
  currentFood: (MealImageFoodCandidate["food"] & { fingerprint?: string }) | null;
  conflict: OutboxConflictDetail | null;
  confirmedUpdate: boolean;
  replaced: boolean;
}

function nutritionFoodToCandidateFood(
  food: NutritionFood
): MealImageFoodCandidate["food"] & { fingerprint?: string } {
  const snapshot = nutritionFoodToCatalogSnapshot(food);
  return {
    _id: food._id || food.name,
    name: food.name,
    aliases: food.aliases,
    category: food.category,
    baseQuantity: food.baseQuantity,
    baseUnit: food.baseUnit,
    servings: food.servings ?? [],
    perBaseNutrition: {
      calories: food.calories,
      protein: food.protein,
      carbs: food.carbs,
      fat: food.fat,
    },
    fingerprint: snapshot.fingerprint,
  };
}

function buildInitialReviewItems(record: NutritionOutboxRecord): ReviewItemState[] {
  const conflictByIdx = new Map<number, OutboxConflictDetail>();
  for (const c of record.conflicts) {
    conflictByIdx.set(c.itemIndex, c);
  }

  if (record.operation === "create_entry") {
    const item = record.payload.item;
    const conflict = conflictByIdx.get(0) ?? null;
    return [
      {
        key: "item-0",
        foodId: item.foodId,
        foodName: item.foodName,
        quantity: item.quantity,
        unit: item.unit,
        catalogSnapshot: item.catalogSnapshot,
        currentFood: conflict?.currentFood ?? null,
        conflict,
        confirmedUpdate: false,
        replaced: false,
      },
    ];
  }

  return record.payload.items.map((item, idx) => {
    const conflict = conflictByIdx.get(idx) ?? null;
    return {
      key: `item-${idx}`,
      foodId: item.foodId,
      foodName: item.foodName,
      quantity: item.quantity,
      unit: item.unit,
      catalogSnapshot: item.catalogSnapshot,
      currentFood: conflict?.currentFood ?? null,
      conflict,
      confirmedUpdate: false,
      replaced: false,
    };
  });
}

interface NutritionConflictReviewModalProps {
  record: NutritionOutboxRecord;
  onClose: () => void;
}

export default function NutritionConflictReviewModal({
  record,
  onClose,
}: NutritionConflictReviewModalProps) {
  const isOnline = useOnlineStatus();
  const [items, setItems] = useState<ReviewItemState[]>(() => buildInitialReviewItems(record));
  const [activeSearchKey, setActiveSearchKey] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [searchResults, setSearchResults] = useState<NutritionFood[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useBackOverlay(true, onClose, {
    id: "nutrition-conflict-review-modal",
    canDismiss: () => !isSubmitting,
  });

  const handleConfirmUpdatedValues = (key: string) => {
    setItems((prev) =>
      prev.map((item) => {
        if (item.key !== key || !item.currentFood) return item;
        const nextSnapshot = candidateFoodToCatalogSnapshot(item.currentFood);
        const supportedUnits = getSupportedUnitsForCandidate(item.currentFood);
        const nextUnit = supportedUnits.includes(item.unit)
          ? item.unit
          : item.currentFood.baseUnit;
        return {
          ...item,
          foodId: item.currentFood._id,
          foodName: item.currentFood.name,
          unit: nextUnit,
          catalogSnapshot: nextSnapshot,
          confirmedUpdate: true,
        };
      })
    );
  };

  const handleSearchReplacement = async (term: string) => {
    setSearchTerm(term);
    if (term.trim().length < 2) {
      setSearchResults([]);
      return;
    }
    setIsSearching(true);
    try {
      const results = isOnline
        ? await searchFoods(term.trim())
        : await searchCachedFoodsForUser(record.userId, term.trim());
      setSearchResults(results);
    } catch {
      const cached = await searchCachedFoodsForUser(record.userId, term.trim());
      setSearchResults(cached);
    } finally {
      setIsSearching(false);
    }
  };

  const handleSelectReplacement = (key: string, food: NutritionFood) => {
    const candidateFood = nutritionFoodToCandidateFood(food);
    const snapshot = nutritionFoodToCatalogSnapshot(food);
    setItems((prev) =>
      prev.map((item) =>
        item.key === key
          ? {
              ...item,
              foodId: food._id,
              foodName: food.name,
              unit: food.baseUnit,
              quantity: item.quantity > 0 ? item.quantity : food.baseQuantity,
              catalogSnapshot: snapshot,
              currentFood: candidateFood,
              confirmedUpdate: true,
              replaced: true,
            }
          : item
      )
    );
    setActiveSearchKey(null);
    setSearchTerm("");
    setSearchResults([]);
  };

  const handleQuantityChange = (key: string, raw: string) => {
    const parsed = parseFloat(raw);
    setItems((prev) =>
      prev.map((item) =>
        item.key === key
          ? {
              ...item,
              quantity: Number.isFinite(parsed) ? parsed : 0,
            }
          : item
      )
    );
  };

  const handleUnitChange = (key: string, unit: string) => {
    setItems((prev) =>
      prev.map((item) => (item.key === key ? { ...item, unit } : item))
    );
  };

  const handleRemoveItem = (key: string) => {
    setItems((prev) => (prev.length > 1 ? prev.filter((item) => item.key !== key) : prev));
  };

  const hasUnresolvedConflict = items.some((item) => {
    if (!Number.isFinite(item.quantity) || item.quantity <= 0 || !item.unit.trim()) {
      return true;
    }
    if (item.conflict?.reason === "unavailable_food" && !item.replaced) {
      return true;
    }
    if (item.conflict?.reason === "catalog_changed" && !item.confirmedUpdate && !item.replaced) {
      return true;
    }
    if (item.currentFood) {
      const check = computeCandidateMacroPreview(item.currentFood, item.quantity, item.unit);
      if (!check.preview || check.error) {
        return true;
      }
    }
    return false;
  });

  const handleSubmit = async () => {
    if (isSubmitting || hasUnresolvedConflict) return;
    setIsSubmitting(true);
    try {
      let submitted = false;
      if (record.operation === "create_entry") {
        const first = items[0];
        const preview = first.currentFood
          ? computeCandidateMacroPreview(first.currentFood, first.quantity, first.unit).preview
          : record.payload.item.previewMacros ?? null;
        submitted = await resolveAndResubmitOutboxItem(record.id, {
          operation: "create_entry",
          date: record.date,
          payload: {
            item: {
              ...(first.foodId ? { foodId: first.foodId } : {}),
              foodName: first.foodName,
              quantity: first.quantity,
              unit: first.unit.trim(),
              ...(record.payload.item.mealCategory
                ? { mealCategory: record.payload.item.mealCategory }
                : {}),
              ...(first.catalogSnapshot ? { catalogSnapshot: first.catalogSnapshot } : {}),
              previewMacros: preview,
            },
          },
        });
      } else {
        let totalCalories = 0;
        let totalProtein = 0;
        let totalCarbs = 0;
        let totalFat = 0;
        let allHavePreview = true;

        const nextItems = items.map((item) => {
          const preview = item.currentFood
            ? computeCandidateMacroPreview(item.currentFood, item.quantity, item.unit).preview
            : null;
          if (preview) {
            totalCalories += preview.calories;
            totalProtein += preview.protein;
            totalCarbs += preview.carbs;
            totalFat += preview.fat;
          } else {
            allHavePreview = false;
          }
          return {
            ...(item.foodId ? { foodId: item.foodId } : {}),
            foodName: item.foodName,
            quantity: item.quantity,
            unit: item.unit.trim(),
            ...(item.catalogSnapshot ? { catalogSnapshot: item.catalogSnapshot } : {}),
            previewMacros: preview,
          };
        });

        submitted = await resolveAndResubmitOutboxItem(record.id, {
          operation: "quick_log_meal",
          date: record.date,
          payload: {
            label: record.payload.label,
            ...(record.payload.mealCategory
              ? { mealCategory: record.payload.mealCategory }
              : {}),
            items: nextItems,
            previewTotals: allHavePreview
              ? {
                  calories: totalCalories,
                  protein: totalProtein,
                  carbs: totalCarbs,
                  fat: totalFat,
                }
              : null,
          },
        });
      }

      if (!submitted) {
        toast.error("This entry is currently syncing. Wait for sync to finish and try again.");
        return;
      }

      toast.success(
        isOnline
          ? "Resubmitted with updated details."
          : "Updated locally — waiting for network to sync."
      );
      onClose();
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDiscard = async () => {
    if (
      typeof window !== "undefined" &&
      !window.confirm("Discard this pending nutrition entry? This cannot be undone.")
    ) {
      return;
    }
    setIsSubmitting(true);
    try {
      const removed = await discardOutboxItem(record.id);
      if (removed) {
        toast.success("Pending entry discarded.");
        onClose();
      } else {
        toast.error("This entry is currently syncing. Wait for sync to finish and try again.");
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="nutrition-conflict-title"
      data-testid="nutrition-conflict-review-modal"
      className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center bg-black/50 p-3 sm:p-4"
    >
      <div className="w-full max-w-lg max-h-[90dvh] overflow-y-auto rounded-2xl border border-[#E5E7EB] bg-white p-4 sm:p-5 shadow-xl space-y-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <h2
              id="nutrition-conflict-title"
              className="text-base sm:text-lg font-bold text-[#111827] break-words"
            >
              Review Pending Entry
            </h2>
            <p className="text-xs text-[#6B7280] mt-0.5 break-words">
              Intended log date: <strong className="text-[#111827]">{record.date}</strong>. Resolve catalog changes before resubmitting.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close review modal"
            disabled={isSubmitting}
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#6B7280] hover:bg-[#F1F3F5] shrink-0"
          >
            <X size={20} />
          </button>
        </div>

        <div className="space-y-3">
          {items.map((item) => {
            const expected = item.conflict?.expectedSnapshot;
            const current = item.currentFood;
            const unitOptions = current
              ? getSupportedUnitsForCandidate(current)
              : [item.unit];
            const previewCheck = current
              ? computeCandidateMacroPreview(current, item.quantity, item.unit)
              : null;

            return (
              <div
                key={item.key}
                data-testid={`conflict-item-${item.key}`}
                className="rounded-xl border border-[#E5E7EB] bg-[#F7F8FA] p-3.5 space-y-2.5 min-w-0"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <h3 className="text-sm font-bold text-[#111827] break-words">
                      {item.foodName}
                    </h3>
                    {item.conflict && !item.replaced && (
                      <p className="text-[11px] font-semibold text-red-800 flex items-start gap-1 mt-0.5">
                        <AlertTriangle size={12} className="mt-0.5 shrink-0" aria-hidden="true" />
                        <span className="break-words">{item.conflict.message}</span>
                      </p>
                    )}
                    {item.replaced && (
                      <p className="text-[11px] font-semibold text-emerald-700 mt-0.5">
                        Replaced with {item.foodName}
                      </p>
                    )}
                    {!item.replaced && item.confirmedUpdate && (
                      <p className="text-[11px] font-semibold text-emerald-700 mt-0.5">
                        Updated catalog values confirmed
                      </p>
                    )}
                  </div>
                  {record.operation === "quick_log_meal" && items.length > 1 && (
                    <button
                      type="button"
                      aria-label={`Remove ${item.foodName}`}
                      onClick={() => handleRemoveItem(item.key)}
                      className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-[#6B7280] hover:bg-red-50 hover:text-red-600 shrink-0"
                    >
                      <Trash2 size={15} />
                    </button>
                  )}
                </div>

                {expected && current && !item.replaced && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                    <div className="rounded-lg border border-amber-200 bg-amber-50 p-2">
                      <p className="font-bold text-amber-900">Saved Offline (Old)</p>
                      <p className="text-amber-800 tabular-nums">
                        {expected.calories} kcal · P {expected.protein}g · C {expected.carbs}g · F {expected.fat}g / {expected.baseQuantity} {expected.baseUnit}
                      </p>
                    </div>
                    <div className="rounded-lg border border-cyan-200 bg-cyan-50 p-2">
                      <p className="font-bold text-cyan-900">Current Catalog</p>
                      <p className="text-cyan-800 tabular-nums">
                        {current.perBaseNutrition.calories} kcal · P {current.perBaseNutrition.protein}g · C {current.perBaseNutrition.carbs}g · F {current.perBaseNutrition.fat}g / {current.baseQuantity} {current.baseUnit}
                      </p>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="number"
                    inputMode="decimal"
                    min={0.01}
                    max={10000}
                    step="any"
                    aria-label={`${item.foodName} quantity`}
                    value={item.quantity || ""}
                    onChange={(e) => handleQuantityChange(item.key, e.target.value)}
                    className="w-24 min-h-[44px] rounded-lg border border-[#E5E7EB] bg-white px-2.5 text-center text-sm font-bold text-[#111827] outline-none focus:ring-2 focus:ring-cyan-500"
                  />
                  <select
                    aria-label={`${item.foodName} unit`}
                    value={item.unit}
                    onChange={(e) => handleUnitChange(item.key, e.target.value)}
                    className="min-h-[44px] rounded-lg border border-[#E5E7EB] bg-white px-2.5 text-sm font-medium text-[#111827] outline-none focus:ring-2 focus:ring-cyan-500"
                  >
                    {!unitOptions.includes(item.unit) && (
                      <option value={item.unit}>{item.unit}</option>
                    )}
                    {unitOptions.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>

                {previewCheck?.preview && (
                  <p className="text-[11px] font-bold text-[#374151] tabular-nums">
                    Updated preview: {previewCheck.preview.calories} kcal · P {previewCheck.preview.protein}g · C {previewCheck.preview.carbs}g · F {previewCheck.preview.fat}g
                  </p>
                )}
                {previewCheck?.error && (
                  <p className="text-[11px] font-semibold text-red-700 break-words">
                    {previewCheck.error}
                  </p>
                )}

                <div className="flex flex-wrap gap-2">
                  {current && item.conflict?.reason === "catalog_changed" && !item.confirmedUpdate && !item.replaced && (
                    <button
                      type="button"
                      data-testid={`confirm-updated-values-${item.key}`}
                      onClick={() => handleConfirmUpdatedValues(item.key)}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-cyan-600 px-3 py-2 text-xs font-bold text-white hover:bg-cyan-700 transition"
                    >
                      <Check size={14} aria-hidden="true" />
                      Confirm Updated Values
                    </button>
                  )}

                  <button
                    type="button"
                    data-testid={`replace-food-toggle-${item.key}`}
                    onClick={() => {
                      setActiveSearchKey(activeSearchKey === item.key ? null : item.key);
                      setSearchTerm("");
                      setSearchResults([]);
                    }}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#E5E7EB] bg-white px-3 py-2 text-xs font-bold text-[#374151] hover:bg-[#F1F3F5] transition"
                  >
                    <Search size={14} aria-hidden="true" />
                    Replace Food
                  </button>
                </div>

                {activeSearchKey === item.key && (
                  <div className="rounded-lg border border-[#E5E7EB] bg-white p-2.5 space-y-2">
                    <input
                      type="text"
                      value={searchTerm}
                      onChange={(e) => void handleSearchReplacement(e.target.value)}
                      placeholder={
                        isOnline ? "Search food catalog..." : "Search cached foods..."
                      }
                      aria-label="Search replacement food"
                      className="w-full min-h-[44px] rounded-lg border border-[#E5E7EB] bg-[#F7F8FA] px-3 text-sm text-[#111827] outline-none focus:ring-2 focus:ring-cyan-500"
                    />
                    {isSearching ? (
                      <p className="text-xs text-[#6B7280] px-1">Searching...</p>
                    ) : searchResults.length > 0 ? (
                      <div className="max-h-40 overflow-y-auto divide-y divide-[#F1F3F5]">
                        {searchResults.map((food) => (
                          <button
                            key={food._id || food.name}
                            type="button"
                            onClick={() => handleSelectReplacement(item.key, food)}
                            className="w-full min-h-[44px] flex items-center justify-between gap-2 px-2 py-2 text-left text-xs hover:bg-cyan-50"
                          >
                            <span className="font-bold text-[#111827] break-words">
                              {food.name}
                            </span>
                            <span className="text-[#6B7280] shrink-0 tabular-nums">
                              {food.calories} kcal / {food.baseQuantity} {food.baseUnit}
                            </span>
                          </button>
                        ))}
                      </div>
                    ) : searchTerm.trim().length >= 2 ? (
                      <p className="text-xs text-[#6B7280] px-1">
                        {isOnline
                          ? "No matching foods found."
                          : "Food unavailable offline."}
                      </p>
                    ) : null}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="flex flex-col-reverse sm:flex-row sm:justify-between gap-2.5 pt-1">
          <button
            type="button"
            data-testid="conflict-discard-button"
            disabled={isSubmitting}
            onClick={() => void handleDiscard()}
            className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-sm font-bold text-red-700 hover:bg-red-100"
          >
            <Trash2 size={15} aria-hidden="true" />
            Discard
          </button>

          <div className="flex flex-col-reverse sm:flex-row gap-2">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={onClose}
              className="min-h-[44px] rounded-xl border border-[#E5E7EB] bg-[#F7F8FA] px-4 py-2 text-sm font-bold text-[#374151] hover:bg-[#F1F3F5]"
            >
              Cancel
            </button>
            <button
              type="button"
              data-testid="conflict-resubmit-button"
              disabled={hasUnresolvedConflict || isSubmitting}
              onClick={() => void handleSubmit()}
              className="min-h-[44px] rounded-xl bg-cyan-600 px-5 py-2 text-sm font-bold text-white hover:bg-cyan-700 transition disabled:opacity-50"
            >
              {isSubmitting ? "Saving..." : "Save & Resubmit"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
