import { useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { AlertTriangle, Trash2, X, Zap } from "lucide-react";
import { quickLogMeal } from "../../services/mealTemplate.service";
import { getErrorMessage } from "../../services/api";
import { syncNutritionCachesAfterEntryMutation } from "../../utils/nutritionCache";
import { getSupportedUnitsForCandidate } from "../../utils/nutritionPreview";
import {
  computeMealItemsPreview,
  generateClientRequestId,
  resolveSubmissionClientRequestId,
  scaleMealItemQuantity,
} from "../../utils/mealTemplates";
import { useBackOverlay } from "../../hooks/useBackOverlay";
import { useOnlineStatus } from "../../hooks/useOnlineStatus";
import {
  enqueueQuickLogMeal,
  getNutritionOutboxSnapshot,
  isTransientNutritionNetworkError,
} from "../../lib/nutritionOutbox";
import { candidateFoodToCatalogSnapshot } from "../../utils/foodCatalogFingerprint";
import {
  MEAL_CATEGORY_LABELS,
  type EditableMealItem,
  type MealCategory,
} from "../../types/mealTemplate.types";

const SCALE_FACTORS = [0.5, 1, 1.5, 2] as const;

interface MealQuickLogModalProps {
  title: string;
  date: string;
  mealCategory?: MealCategory | null;
  initialItems: EditableMealItem[];
  onClose: () => void;
}

export default function MealQuickLogModal({
  title,
  date,
  mealCategory,
  initialItems,
  onClose,
}: MealQuickLogModalProps) {
  const [items, setItems] = useState<EditableMealItem[]>(initialItems);
  const [activeScale, setActiveScale] = useState<number>(1);
  const [scaleWarnings, setScaleWarnings] = useState<string[]>([]);
  const [clientRequestId, setClientRequestId] = useState<string>(() => generateClientRequestId());
  const lastSubmittedSignatureRef = useRef<string | null>(null);
  const [isQueueing, setIsQueueing] = useState<boolean>(false);
  const queryClient = useQueryClient();
  const isOnline = useOnlineStatus();

  const buildQuickLogSignature = (snapshotItems: EditableMealItem[]) =>
    JSON.stringify({
      date,
      mealCategory: mealCategory ?? null,
      items: snapshotItems.map((item) => ({
        foodId: item.foodId ?? null,
        foodName: item.foodName,
        quantity: item.quantity,
        unit: item.unit.trim(),
        fingerprint: item.food ? candidateFoodToCatalogSnapshot(item.food).fingerprint : null,
      })),
    });

  const enqueueOffline = async (
    requestIdToUse: string,
    snapshotItems: EditableMealItem[] = items,
    initialError?: unknown
  ) => {
    const userId = getNutritionOutboxSnapshot().userId;
    if (!userId) {
      toast.error("Sign in online once before saving meals offline.");
      return;
    }
    setIsQueueing(true);
    try {
      const currentPreview = computeMealItemsPreview(snapshotItems);
      const outboxItems = snapshotItems.map((item) => {
        const previewEntry = currentPreview.perItem.find((p) => p.localId === item.localId);
        return {
          ...(item.foodId ? { foodId: item.foodId } : {}),
          foodName: item.foodName,
          quantity: item.quantity,
          unit: item.unit.trim(),
          ...(item.food ? { catalogSnapshot: candidateFoodToCatalogSnapshot(item.food) } : {}),
          previewMacros: previewEntry?.preview ?? null,
        };
      });
      const queued = await enqueueQuickLogMeal({
        userId,
        date,
        label: title,
        ...(mealCategory ? { mealCategory } : {}),
        items: outboxItems,
        previewTotals: currentPreview.totals,
        clientRequestId: requestIdToUse,
        ...(initialError !== undefined ? { initialError } : {}),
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
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save meal offline.");
    } finally {
      setIsQueueing(false);
    }
  };

  const logMutation = useMutation({
    mutationFn: (vars: { requestId: string; snapshotItems: EditableMealItem[] }) =>
      quickLogMeal({
        date,
        ...(mealCategory ? { mealCategory } : {}),
        clientRequestId: vars.requestId,
        items: vars.snapshotItems.map((item) => ({
          ...(item.foodId ? { foodId: item.foodId } : { foodName: item.foodName }),
          quantity: item.quantity,
          unit: item.unit.trim(),
          ...(item.food ? { catalogSnapshot: candidateFoodToCatalogSnapshot(item.food) } : {}),
        })),
      }),
    onSuccess: (res) => {
      syncNutritionCachesAfterEntryMutation(queryClient, [res.date || date]);
      toast.success(
        `Logged ${res.entries.length} ${res.entries.length === 1 ? "item" : "items"} (${res.totals.calories} kcal).`
      );
      onClose();
    },
    onError: (err, vars) => {
      if (isTransientNutritionNetworkError(err) && getNutritionOutboxSnapshot().userId) {
        void enqueueOffline(vars.requestId, vars.snapshotItems, err);
        return;
      }
      toast.error(getErrorMessage(err));
    },
  });

  useBackOverlay(true, onClose, {
    id: "meal-quick-log-modal",
    canDismiss: () => !logMutation.isPending && !isQueueing,
  });

  const previewResult = computeMealItemsPreview(items);

  const handleApplyScale = (factor: number) => {
    setActiveScale(factor);
    const warnings: string[] = [];

    setItems((prev) =>
      prev.map((item) => {
        const res = scaleMealItemQuantity(item.baseQuantityRef, item.unit, factor);
        if (res.warning) {
          warnings.push(`${item.foodName}: ${res.warning}`);
        }
        return res.quantity !== null ? { ...item, quantity: res.quantity } : item;
      })
    );
    setScaleWarnings(warnings);
  };

  const handleQuantityChange = (localId: string, raw: string) => {
    const parsed = parseFloat(raw);
    setItems((prev) =>
      prev.map((item) =>
        item.localId === localId
          ? {
              ...item,
              quantity: Number.isFinite(parsed) ? parsed : 0,
              baseQuantityRef: Number.isFinite(parsed) && parsed > 0 ? parsed : item.baseQuantityRef,
            }
          : item
      )
    );
    setActiveScale(1);
    setScaleWarnings([]);
  };

  const handleUnitChange = (localId: string, nextUnit: string) => {
    setItems((prev) =>
      prev.map((item) =>
        item.localId === localId ? { ...item, unit: nextUnit } : item
      )
    );
    setScaleWarnings([]);
  };

  const handleRemoveItem = (localId: string) => {
    setItems((prev) => prev.filter((item) => item.localId !== localId));
  };

  const handleConfirmLog = () => {
    if (logMutation.isPending || isQueueing) return;
    if (!previewResult.canSubmit) {
      toast.error("Remove unavailable items or fix invalid quantities before logging.");
      return;
    }
    const snapshotItems = items.map((item) => ({ ...item }));
    const nextSignature = buildQuickLogSignature(snapshotItems);
    const resolvedId = resolveSubmissionClientRequestId({
      currentId: clientRequestId,
      previousSignature: lastSubmittedSignatureRef.current,
      nextSignature,
    });
    lastSubmittedSignatureRef.current = resolvedId.nextSignature;
    if (resolvedId.rotated) {
      setClientRequestId(resolvedId.clientRequestId);
    }

    if (!isOnline) {
      void enqueueOffline(resolvedId.clientRequestId, snapshotItems);
      return;
    }
    logMutation.mutate({ requestId: resolvedId.clientRequestId, snapshotItems });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="meal-quick-log-title"
      data-testid="meal-quick-log-modal"
      className="fixed inset-0 z-[75] flex items-end sm:items-center justify-center bg-black/50 p-3 sm:p-4"
    >
      <div className="w-full max-w-lg max-h-[90dvh] overflow-y-auto rounded-2xl border border-[#E5E7EB] bg-white p-4 sm:p-5 shadow-xl space-y-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <h2
              id="meal-quick-log-title"
              className="text-base sm:text-lg font-bold text-[#111827] break-words [overflow-wrap:anywhere]"
            >
              Quick Log: {title}
            </h2>
            <p className="text-xs text-[#6B7280] mt-0.5 break-words">
              Adding to {date}
              {mealCategory ? ` · ${MEAL_CATEGORY_LABELS[mealCategory]}` : ""}. Creates new entries without modifying templates or past logs.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close quick log preview"
            disabled={logMutation.isPending}
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#6B7280] hover:bg-[#F1F3F5] shrink-0"
          >
            <X size={20} />
          </button>
        </div>

        {/* Portion Scaling Controls */}
        <div className="space-y-1.5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#6B7280]">
            Scale Portions
          </p>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Scale meal portions">
            {SCALE_FACTORS.map((factor) => (
              <button
                key={factor}
                type="button"
                data-testid={`quick-log-scale-${factor}`}
                aria-pressed={activeScale === factor}
                onClick={() => handleApplyScale(factor)}
                className={`min-h-[44px] min-w-[52px] rounded-xl border px-3 text-xs font-bold tabular-nums transition ${
                  activeScale === factor
                    ? "bg-cyan-600 border-cyan-600 text-white"
                    : "bg-[#F7F8FA] border-[#E5E7EB] text-[#374151] hover:bg-[#F1F3F5]"
                }`}
              >
                {factor}×
              </button>
            ))}
          </div>
          {scaleWarnings.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-medium text-amber-900 space-y-0.5">
              {scaleWarnings.map((w, idx) => (
                <p key={idx} className="break-words">
                  {w}
                </p>
              ))}
            </div>
          )}
        </div>

        {/* Editable Item List */}
        <div className="space-y-2.5">
          {items.length === 0 ? (
            <p className="rounded-xl border border-dashed border-[#D1D5DB] bg-[#F7F8FA] p-4 text-xs text-[#6B7280] text-center">
              All items removed. Close to cancel logging.
            </p>
          ) : (
            items.map((item) => {
              const itemPreview = previewResult.perItem.find(
                (p) => p.localId === item.localId
              );
              const unitOptions = item.food
                ? getSupportedUnitsForCandidate(item.food)
                : [item.unit];
              const isUnavailable = item.availability === "unavailable_food" || !item.food;

              return (
                <div
                  key={item.localId}
                  data-testid={`quick-log-item-${item.localId}`}
                  className={`rounded-xl border p-3 space-y-2 min-w-0 ${
                    isUnavailable
                      ? "border-amber-300 bg-amber-50/70"
                      : "border-[#E5E7EB] bg-[#F7F8FA]"
                  }`}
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

                  {!isUnavailable ? (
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
                    </div>
                  ) : null}

                  {itemPreview?.preview ? (
                    <p className="text-[11px] font-bold text-[#374151] tabular-nums">
                      {itemPreview.preview.calories} kcal · P {itemPreview.preview.protein}g · C{" "}
                      {itemPreview.preview.carbs}g · F {itemPreview.preview.fat}g
                    </p>
                  ) : (
                    <p className="text-[11px] font-semibold text-amber-900 flex items-start gap-1.5">
                      <AlertTriangle size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
                      <span className="break-words">{itemPreview?.error}</span>
                    </p>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Deterministic Totals Preview */}
        {previewResult.totals ? (
          <div
            data-testid="quick-log-totals"
            className="rounded-xl border border-cyan-200 bg-cyan-50 px-4 py-3 space-y-1.5"
          >
            <p className="text-[10px] font-bold uppercase tracking-wider text-cyan-800">
              Recalculated Meal Total (Deterministic)
            </p>
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm font-extrabold text-[#111827] tabular-nums">
              <span>{previewResult.totals.calories} kcal</span>
              <div className="flex flex-wrap gap-3 text-xs font-bold">
                <span className="text-cyan-800">P {previewResult.totals.protein}g</span>
                <span className="text-blue-800">C {previewResult.totals.carbs}g</span>
                <span className="text-orange-700">F {previewResult.totals.fat}g</span>
              </div>
            </div>
          </div>
        ) : items.length > 0 ? (
          <div
            data-testid="quick-log-blocked-notice"
            className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-900 flex items-start gap-2"
          >
            <AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
            <p className="break-words">
              Total nutrition cannot be finalized until unavailable or invalid items are removed or fixed.
              {previewResult.knownTotals.calories > 0 &&
                ` Known subtotal: ${previewResult.knownTotals.calories} kcal.`}
            </p>
          </div>
        ) : null}

        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5 pt-1">
          <button
            type="button"
            disabled={logMutation.isPending || isQueueing}
            onClick={onClose}
            className="min-h-[44px] rounded-xl border border-[#E5E7EB] bg-[#F7F8FA] px-4 py-2 text-sm font-bold text-[#374151] hover:bg-[#F1F3F5]"
          >
            Cancel
          </button>
          <button
            type="button"
            data-testid="confirm-quick-log-button"
            disabled={!previewResult.canSubmit || logMutation.isPending || isQueueing}
            onClick={handleConfirmLog}
            className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-cyan-600 px-5 py-2 text-sm font-bold text-white hover:bg-cyan-700 transition disabled:opacity-50"
          >
            <Zap size={16} aria-hidden="true" />
            {logMutation.isPending || isQueueing
              ? isOnline
                ? "Logging..."
                : "Saving offline..."
              : isOnline
                ? `Add to Log (${date})`
                : `Save Offline (${date})`}
          </button>
        </div>
      </div>
    </div>
  );
}
