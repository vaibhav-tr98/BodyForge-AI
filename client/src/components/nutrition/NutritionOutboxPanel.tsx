import { useState } from "react";
import toast from "react-hot-toast";
import {
  AlertTriangle,
  Clock,
  RefreshCw,
  ShieldAlert,
  Trash2,
  WifiOff,
  Layers,
} from "lucide-react";
import {
  discardOutboxItem,
  flushNutritionOutbox,
  retryOutboxItem,
  useNutritionOutbox,
} from "../../lib/nutritionOutbox";
import { useOnlineStatus } from "../../hooks/useOnlineStatus";
import { MEAL_CATEGORY_LABELS } from "../../types/mealTemplate.types";
import type { NutritionOutboxRecord } from "../../types/nutritionOutbox.types";

interface NutritionOutboxPanelProps {
  selectedDate: string;
  onReviewItem: (record: NutritionOutboxRecord) => void;
}

const STATUS_BADGE_MAP: Record<
  Exclude<NutritionOutboxRecord["status"], "synced">,
  { label: string; className: string }
> = {
  queued: {
    label: "Saved locally — waiting for network",
    className: "border-amber-200 bg-amber-50 text-amber-900",
  },
  syncing: {
    label: "Syncing",
    className: "border-cyan-200 bg-cyan-50 text-cyan-800",
  },
  retry_wait: {
    label: "Retry scheduled",
    className: "border-orange-200 bg-orange-50 text-orange-900",
  },
  needs_review: {
    label: "Needs your attention",
    className: "border-red-200 bg-red-50 text-red-800",
  },
};

export default function NutritionOutboxPanel({
  selectedDate,
  onReviewItem,
}: NutritionOutboxPanelProps) {
  const outbox = useNutritionOutbox();
  const isOnline = useOnlineStatus();
  const [busyId, setBusyId] = useState<string | null>(null);

  const visibleRecords = outbox.records.filter(
    (r) => r.status !== "synced" && (r.date === selectedDate || r.status === "needs_review")
  );
  const otherDatePendingCount = outbox.records.filter(
    (r) => r.status !== "synced" && r.date !== selectedDate && r.status !== "needs_review"
  ).length;

  if (!outbox.authRequired && visibleRecords.length === 0 && otherDatePendingCount === 0) {
    return null;
  }

  const handleRetry = async (record: NutritionOutboxRecord) => {
    setBusyId(record.id);
    try {
      await retryOutboxItem(record.id);
    } finally {
      setBusyId(null);
    }
  };

  const handleDiscard = async (record: NutritionOutboxRecord) => {
    const label =
      record.operation === "create_entry"
        ? record.payload.item.foodName
        : record.payload.label;
    if (
      typeof window !== "undefined" &&
      !window.confirm(`Discard pending offline entry "${label}"? This cannot be undone.`)
    ) {
      return;
    }
    setBusyId(record.id);
    try {
      const removed = await discardOutboxItem(record.id);
      if (removed) {
        toast.success("Pending entry discarded.");
      } else {
        toast.error("This entry is currently syncing. Wait for sync to finish and try again.");
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleSyncAll = () => {
    if (!isOnline || !outbox.canSync || outbox.authRequired || outbox.isSyncing) return;
    void flushNutritionOutbox({ manual: true });
  };

  return (
    <div
      data-testid="nutrition-outbox-panel"
      aria-label="Pending offline nutrition entries"
      className="space-y-2.5 min-w-0"
    >
      {outbox.authRequired && (
        <div
          data-testid="outbox-auth-required-banner"
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-900"
        >
          <ShieldAlert size={16} className="mt-0.5 shrink-0 text-red-600" aria-hidden="true" />
          <p className="min-w-0 break-words leading-snug">
            Authentication required — pending nutrition entries are saved safely on this device. Sign in again to sync them.
          </p>
        </div>
      )}

      {(visibleRecords.length > 0 || otherDatePendingCount > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#4B5563]">
              <Clock size={13} className="shrink-0" aria-hidden="true" />
              Pending Sync ({visibleRecords.length + otherDatePendingCount})
            </span>
            {!isOnline && (
              <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                <WifiOff size={11} aria-hidden="true" />
                Offline
              </span>
            )}
          </div>

          {isOnline && outbox.canSync && !outbox.authRequired && visibleRecords.some((r) => r.status === "queued" || r.status === "retry_wait") && (
            <button
              type="button"
              data-testid="outbox-sync-now-button"
              disabled={outbox.isSyncing}
              onClick={handleSyncAll}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-cyan-200 bg-cyan-50 px-3 py-1.5 text-xs font-bold text-cyan-800 hover:bg-cyan-100 transition disabled:opacity-50"
            >
              <RefreshCw
                size={13}
                className={outbox.isSyncing ? "animate-spin" : ""}
                aria-hidden="true"
              />
              {outbox.isSyncing ? "Syncing..." : "Sync Now"}
            </button>
          )}
        </div>
      )}

      {visibleRecords.map((record) => {
        const badge = STATUS_BADGE_MAP[record.status === "synced" ? "queued" : record.status];
        const isBusy = busyId === record.id || record.status === "syncing";
        const isMealGroup = record.operation === "quick_log_meal";
        const title = isMealGroup ? record.payload.label : record.payload.item.foodName;
        const preview = isMealGroup
          ? record.payload.previewTotals
          : record.payload.item.previewMacros;
        const mealCategory = isMealGroup
          ? record.payload.mealCategory
          : record.payload.item.mealCategory;

        return (
          <article
            key={record.id}
            data-testid={`outbox-item-${record.id}`}
            data-outbox-status={record.status}
            data-outbox-operation={record.operation}
            className="rounded-xl border border-dashed border-amber-300 bg-amber-50/40 p-3.5 space-y-2.5 min-w-0"
          >
            <div className="flex flex-wrap items-start justify-between gap-2 min-w-0">
              <div className="min-w-0 flex-1 basis-[10rem] space-y-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  {isMealGroup && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-[#E5E7EB] bg-white px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#374151]">
                      <Layers size={10} aria-hidden="true" />
                      Meal Group · {record.payload.items.length} items
                    </span>
                  )}
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${badge.className}`}
                  >
                    {badge.label}
                  </span>
                  {record.date !== selectedDate && (
                    <span className="rounded-full border border-[#E5E7EB] bg-white px-2 py-0.5 text-[10px] font-bold text-[#4B5563]">
                      {record.date}
                    </span>
                  )}
                  {mealCategory && (
                    <span className="rounded-full border border-[#E5E7EB] bg-white px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#4B5563]">
                      {MEAL_CATEGORY_LABELS[mealCategory]}
                    </span>
                  )}
                </div>

                <h4 className="text-sm font-bold text-[#111827] break-words [overflow-wrap:anywhere] leading-snug">
                  {title}
                </h4>

                {isMealGroup ? (
                  <p className="text-xs text-[#4B5563] break-words [overflow-wrap:anywhere] leading-snug">
                    {record.payload.items
                      .map((item) => `${item.foodName} (${item.quantity} ${item.unit})`)
                      .join(", ")}
                  </p>
                ) : (
                  <p className="text-xs text-[#4B5563] break-words">
                    {record.payload.item.quantity} {record.payload.item.unit}
                  </p>
                )}
              </div>

              {preview && (
                <div className="text-right shrink-0 tabular-nums">
                  <p className="text-xs font-extrabold text-[#111827]">
                    ~{preview.calories} kcal
                  </p>
                  <p className="text-[10px] font-semibold text-[#6B7280]">
                    P {preview.protein}g · C {preview.carbs}g · F {preview.fat}g
                  </p>
                  <p className="text-[9px] text-[#6B7280]">Preview (unverified)</p>
                </div>
              )}
            </div>

            {record.lastErrorMessage && (
              <div className="flex items-start gap-1.5 rounded-lg border border-red-200/70 bg-white/80 px-2.5 py-2 text-[11px] text-red-900">
                <AlertTriangle size={13} className="mt-0.5 shrink-0 text-red-600" aria-hidden="true" />
                <p className="min-w-0 break-words leading-snug">
                  {record.lastErrorMessage}
                  {record.status === "retry_wait" && record.attemptCount > 0
                    ? ` (Attempt ${record.attemptCount})`
                    : ""}
                </p>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-1">
              {record.status === "needs_review" && (
                <button
                  type="button"
                  data-testid={`outbox-review-${record.id}`}
                  disabled={isBusy}
                  onClick={() => onReviewItem(record)}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-red-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-red-700 transition disabled:opacity-50"
                >
                  <AlertTriangle size={14} aria-hidden="true" />
                  Review & Fix
                </button>
              )}

              {record.status === "retry_wait" && (
                <button
                  type="button"
                  data-testid={`outbox-retry-${record.id}`}
                  disabled={isBusy || !isOnline || !outbox.canSync || outbox.authRequired}
                  onClick={() => void handleRetry(record)}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-cyan-200 bg-white px-3.5 py-2 text-xs font-bold text-cyan-800 hover:bg-cyan-50 transition disabled:opacity-50"
                >
                  <RefreshCw size={14} aria-hidden="true" />
                  Retry
                </button>
              )}

              <button
                type="button"
                data-testid={`outbox-discard-${record.id}`}
                disabled={isBusy}
                onClick={() => void handleDiscard(record)}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#E5E7EB] bg-white px-3 py-2 text-xs font-bold text-[#6B7280] hover:bg-red-50 hover:text-red-600 transition disabled:opacity-50"
              >
                <Trash2 size={14} aria-hidden="true" />
                Discard
              </button>
            </div>
          </article>
        );
      })}

      {otherDatePendingCount > 0 && (
        <p className="text-[11px] font-medium text-[#6B7280] px-1">
          +{otherDatePendingCount} pending {otherDatePendingCount === 1 ? "entry" : "entries"} saved for other dates will sync automatically when online.
        </p>
      )}
    </div>
  );
}
