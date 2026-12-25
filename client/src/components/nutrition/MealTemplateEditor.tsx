import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { AlertTriangle, Plus, Search, Star, Trash2, X } from "lucide-react";
import { searchFoods } from "../../services/nutrition.service";
import {
  createMealTemplate,
  updateMealTemplate,
} from "../../services/mealTemplate.service";
import { getErrorMessage } from "../../services/api";
import { useBackOverlay } from "../../hooks/useBackOverlay";
import { useOnlineStatus } from "../../hooks/useOnlineStatus";
import {
  foodToCandidate,
  getSupportedUnitsForCandidate,
  isMeasurementUnit,
} from "../../utils/nutritionPreview";
import {
  computeMealItemsPreview,
  createLocalMealItemId,
} from "../../utils/mealTemplates";
import {
  MEAL_CATEGORIES,
  MEAL_CATEGORY_LABELS,
  type EditableMealItem,
  type MealCategory,
  type MealTemplateEditorInitial,
} from "../../types/mealTemplate.types";
import type { NutritionFood } from "../../types";

interface MealTemplateEditorProps {
  initial: MealTemplateEditorInitial;
  onClose: () => void;
}

export default function MealTemplateEditor({
  initial,
  onClose,
}: MealTemplateEditorProps) {
  const [name, setName] = useState(initial.name);
  const [category, setCategory] = useState<MealCategory>(initial.category);
  const [isFavorite, setIsFavorite] = useState(initial.isFavorite);
  const [items, setItems] = useState<EditableMealItem[]>(initial.items);
  const [searchQuery, setSearchQuery] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const isOnline = useOnlineStatus();

  const { data: searchResults, isFetching: searchingFoods, isError: searchError } = useQuery({
    queryKey: ["nutrition", "foods", "search", "template", searchQuery],
    queryFn: () => searchFoods(searchQuery),
    enabled: searchQuery.trim().length > 0 && isOnline,
    retry: 0,
  });

  const saveMutation = useMutation({
    mutationFn: async () => {
      const payloadItems = items.map((item) => ({
        ...(item.foodId ? { foodId: item.foodId } : { foodName: item.foodName }),
        quantity: item.quantity,
        unit: item.unit.trim(),
      }));

      if (initial.mode === "edit" && initial.templateId) {
        return updateMealTemplate(initial.templateId, {
          name: name.trim(),
          category,
          isFavorite,
          items: payloadItems,
        });
      }
      return createMealTemplate({
        name: name.trim(),
        category,
        isFavorite,
        items: payloadItems,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["nutrition", "meal-templates"] });
      toast.success(
        initial.mode === "edit" ? "Meal template updated." : "Meal template saved."
      );
      onClose();
    },
    onError: (err) => {
      toast.error(getErrorMessage(err));
    },
  });

  useBackOverlay(true, onClose, {
    id: "meal-template-editor-modal",
    canDismiss: () => !saveMutation.isPending,
  });

  const previewResult = computeMealItemsPreview(items);

  const handleAddFood = (food: NutritionFood) => {
    const defaultUnit =
      food.servings && food.servings.length > 0
        ? food.servings[0].unit
        : food.baseUnit;
    const defaultQty =
      food.servings && food.servings.length > 0
        ? food.servings[0].quantity || 1
        : food.baseQuantity;
    const candidate = foodToCandidate(food, defaultQty, defaultUnit);

    setItems((prev) => [
      ...prev,
      {
        localId: createLocalMealItemId(),
        foodId: food._id ?? null,
        foodName: food.name,
        quantity: defaultQty,
        unit: candidate.effectiveUnit ?? defaultUnit,
        baseQuantityRef: defaultQty,
        availability: "available",
        unavailableReason: null,
        food: candidate.food,
      },
    ]);
    setSearchQuery("");
    setFormError(null);
  };

  const handleQuantityChange = (localId: string, raw: string) => {
    const parsed = parseFloat(raw);
    setItems((prev) =>
      prev.map((item) =>
        item.localId === localId
          ? { ...item, quantity: Number.isFinite(parsed) ? parsed : 0 }
          : item
      )
    );
    setFormError(null);
  };

  const handleUnitChange = (localId: string, nextUnit: string) => {
    setItems((prev) =>
      prev.map((item) =>
        item.localId === localId ? { ...item, unit: nextUnit } : item
      )
    );
    setFormError(null);
  };

  const handleRemoveItem = (localId: string) => {
    setItems((prev) => prev.filter((item) => item.localId !== localId));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (saveMutation.isPending) return;
    if (!isOnline) {
      setFormError("Connect to the internet to save meal templates.");
      return;
    }
    if (!name.trim()) {
      setFormError("Enter a name for this meal template.");
      return;
    }
    if (items.length === 0) {
      setFormError("Add at least one food item to save a template.");
      return;
    }
    if (items.length > 30) {
      setFormError("A meal template can contain at most 30 items.");
      return;
    }
    for (const item of items) {
      if (!Number.isFinite(item.quantity) || item.quantity <= 0 || item.quantity > 10000) {
        setFormError(`Enter a valid quantity (greater than 0, max 10,000) for ${item.foodName}.`);
        return;
      }
      if (!item.unit.trim()) {
        setFormError(`Select a valid unit for ${item.foodName}.`);
        return;
      }
      if (!isMeasurementUnit(item.unit) && !Number.isInteger(item.quantity)) {
        setFormError(`Quantity for "${item.unit}" on ${item.foodName} must be a whole number.`);
        return;
      }
      if (item.availability === "unavailable_food") {
        setFormError(`Remove unavailable food "${item.foodName}" before saving.`);
        return;
      }
    }

    setFormError(null);
    saveMutation.mutate();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="meal-template-editor-title"
      data-testid="meal-template-editor"
      className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/50 p-3 sm:p-4"
    >
      <div className="w-full max-w-lg max-h-[90dvh] overflow-y-auto rounded-2xl border border-[#E5E7EB] bg-white p-4 sm:p-5 shadow-xl space-y-4">
        <div className="flex items-start justify-between gap-2">
          <h2
            id="meal-template-editor-title"
            className="text-base sm:text-lg font-bold text-[#111827] break-words"
          >
            {initial.mode === "edit" ? "Edit Meal Template" : "Save Meal Template"}
          </h2>
          <button
            type="button"
            aria-label="Close template editor"
            disabled={saveMutation.isPending}
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#6B7280] hover:bg-[#F1F3F5] shrink-0"
          >
            <X size={20} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-3">
            <div>
              <label
                htmlFor="meal-template-name"
                className="block text-xs font-bold uppercase tracking-wider text-[#4B5563] mb-1"
              >
                Template Name *
              </label>
              <input
                id="meal-template-name"
                data-testid="meal-template-name-input"
                type="text"
                maxLength={100}
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setFormError(null);
                }}
                placeholder="e.g. Post-workout meal"
                className="w-full min-h-[44px] rounded-xl border border-[#E5E7EB] bg-[#F7F8FA] px-3.5 text-sm font-medium text-[#111827] outline-none focus:border-cyan-500 focus:bg-white"
              />
            </div>

            <div className="flex flex-wrap items-end gap-3">
              <div className="flex-1 min-w-[10rem]">
                <label
                  htmlFor="meal-template-category"
                  className="block text-xs font-bold uppercase tracking-wider text-[#4B5563] mb-1"
                >
                  Meal Category
                </label>
                <select
                  id="meal-template-category"
                  data-testid="meal-template-category-select"
                  value={category}
                  onChange={(e) => setCategory(e.target.value as MealCategory)}
                  className="w-full min-h-[44px] rounded-xl border border-[#E5E7EB] bg-[#F7F8FA] px-3 text-sm font-medium text-[#111827] outline-none focus:border-cyan-500 focus:bg-white"
                >
                  {MEAL_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {MEAL_CATEGORY_LABELS[cat]}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                data-testid="meal-template-editor-favorite"
                aria-pressed={isFavorite}
                onClick={() => setIsFavorite((prev) => !prev)}
                className={`min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border px-3.5 text-xs font-bold transition ${
                  isFavorite
                    ? "bg-amber-50 border-amber-300 text-amber-800"
                    : "bg-[#F7F8FA] border-[#E5E7EB] text-[#4B5563]"
                }`}
              >
                <Star
                  size={15}
                  className={isFavorite ? "fill-amber-500 text-amber-500" : ""}
                  aria-hidden="true"
                />
                Favorite
              </button>
            </div>
          </div>

          {/* Add foods using existing searchFoods API */}
          <div className="space-y-2">
            <label
              htmlFor="meal-template-food-search"
              className="block text-xs font-bold uppercase tracking-wider text-[#4B5563]"
            >
              Add Food from Catalog
            </label>
            <div className="relative">
              <Search
                size={16}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#6B7280]"
                aria-hidden="true"
              />
              <input
                id="meal-template-food-search"
                data-testid="meal-template-food-search"
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search chicken, rice, curd..."
                className="w-full min-h-[44px] rounded-xl border border-[#E5E7EB] bg-[#F7F8FA] pl-9 pr-3 text-sm font-medium text-[#111827] outline-none focus:border-cyan-500 focus:bg-white"
              />
            </div>

            {searchQuery.trim().length > 0 && (
              <div className="max-h-44 overflow-y-auto rounded-xl border border-[#E5E7EB] bg-white divide-y divide-[#E5E7EB]">
                {searchingFoods ? (
                  <p className="p-3 text-xs text-[#6B7280]">Searching catalog...</p>
                ) : searchError ? (
                  <p className="p-3 text-xs text-red-600">Unable to search food catalog.</p>
                ) : searchResults && searchResults.length > 0 ? (
                  searchResults.map((food, idx) => (
                    <button
                      key={food._id ?? `${food.name}-${idx}`}
                      type="button"
                      data-testid={`template-add-food-${idx}`}
                      onClick={() => handleAddFood(food)}
                      className="w-full min-h-[44px] flex items-center justify-between gap-2 px-3 py-2 text-left hover:bg-[#F7F8FA] transition"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-bold text-[#111827] break-words">
                          {food.name}
                        </span>
                        <span className="block text-[11px] text-[#6B7280]">
                          {food.calories} kcal / {food.baseQuantity}
                          {food.baseUnit}
                        </span>
                      </span>
                      <Plus size={16} className="text-cyan-600 shrink-0" aria-hidden="true" />
                    </button>
                  ))
                ) : (
                  <p className="p-3 text-xs text-[#6B7280]">No matching catalog foods found.</p>
                )}
              </div>
            )}
          </div>

          {/* Template items */}
          <div className="space-y-2.5">
            <p className="text-xs font-bold uppercase tracking-wider text-[#4B5563]">
              Items ({items.length})
            </p>
            {items.length === 0 ? (
              <p className="rounded-xl border border-dashed border-[#D1D5DB] bg-[#F7F8FA] p-4 text-xs text-[#6B7280] text-center">
                Search and add at least one food item above.
              </p>
            ) : (
              <div className="space-y-2">
                {items.map((item) => {
                  const unitOptions = item.food
                    ? getSupportedUnitsForCandidate(item.food)
                    : [item.unit];
                  const itemPreview = previewResult.perItem.find(
                    (p) => p.localId === item.localId
                  );

                  return (
                    <div
                      key={item.localId}
                      data-testid={`template-editor-item-${item.localId}`}
                      className="rounded-xl border border-[#E5E7EB] bg-[#F7F8FA] p-3 space-y-2 min-w-0"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-sm font-bold text-[#111827] break-words [overflow-wrap:anywhere] min-w-0 flex-1">
                          {item.foodName}
                        </span>
                        <button
                          type="button"
                          aria-label={`Remove ${item.foodName}`}
                          onClick={() => handleRemoveItem(item.localId)}
                          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-[#6B7280] hover:bg-red-50 hover:text-red-500 shrink-0"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="number"
                          inputMode="decimal"
                          min={0.01}
                          max={10000}
                          step="any"
                          aria-label={`${item.foodName} quantity`}
                          value={item.quantity || ""}
                          onChange={(e) => handleQuantityChange(item.localId, e.target.value)}
                          className="w-24 min-h-[44px] rounded-lg border border-[#E5E7EB] bg-white px-2.5 text-center text-sm font-bold text-[#111827] outline-none focus:ring-2 focus:ring-cyan-500"
                        />
                        {item.food ? (
                          <select
                            aria-label={`${item.foodName} unit`}
                            value={item.unit}
                            onChange={(e) => handleUnitChange(item.localId, e.target.value)}
                            className="min-h-[44px] rounded-lg border border-[#E5E7EB] bg-white px-2.5 text-sm font-medium text-[#111827] outline-none focus:ring-2 focus:ring-cyan-500"
                          >
                            {unitOptions.map((u) => (
                              <option key={u} value={u}>
                                {u}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="text-xs font-semibold text-[#4B5563] px-2">
                            {item.unit}
                          </span>
                        )}
                      </div>

                      {itemPreview?.preview ? (
                        <p className="text-[11px] font-medium text-[#4B5563] tabular-nums">
                          {itemPreview.preview.calories} kcal · P {itemPreview.preview.protein}g · C{" "}
                          {itemPreview.preview.carbs}g · F {itemPreview.preview.fat}g
                        </p>
                      ) : item.food ? (
                        <p className="text-[11px] font-semibold text-amber-800 break-words">
                          {itemPreview?.error}
                        </p>
                      ) : (
                        <p className="text-[11px] font-medium text-[#6B7280] break-words">
                          Will be verified against the food catalog when saved.
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {previewResult.totals && (
            <div className="rounded-xl border border-cyan-100 bg-cyan-50/70 px-3.5 py-2.5 text-xs font-bold text-cyan-900 flex flex-wrap items-center justify-between gap-2 tabular-nums">
              <span>Estimated Total: {previewResult.totals.calories} kcal</span>
              <span>
                P {previewResult.totals.protein}g · C {previewResult.totals.carbs}g · F{" "}
                {previewResult.totals.fat}g
              </span>
            </div>
          )}

          {formError && (
            <div
              role="alert"
              data-testid="meal-template-editor-error"
              className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700"
            >
              <AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
              <span className="break-words">{formError}</span>
            </div>
          )}

          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5 pt-2">
            <button
              type="button"
              disabled={saveMutation.isPending}
              onClick={onClose}
              className="min-h-[44px] rounded-xl border border-[#E5E7EB] bg-[#F7F8FA] px-4 py-2 text-sm font-bold text-[#374151] hover:bg-[#F1F3F5]"
            >
              Cancel
            </button>
            <button
              type="submit"
              data-testid="save-meal-template-submit"
              disabled={saveMutation.isPending || !isOnline}
              className="min-h-[44px] rounded-xl bg-cyan-600 px-5 py-2 text-sm font-bold text-white hover:bg-cyan-700 transition disabled:opacity-50"
            >
              {saveMutation.isPending
                ? "Saving..."
                : initial.mode === "edit"
                  ? "Save Changes"
                  : "Save Template"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
