import React, { useEffect, useRef, useState } from "react";
import { AlertCircle, CalendarPlus, RefreshCw, X } from "lucide-react";
import { useCreateManualActivitySession } from "../../hooks/useActivities";
import { getErrorMessage } from "../../services/api";
import {
  type ActivityDefinition,
  type ActivityMeasurementsFormState,
  type ActivitySession,
  TRACKING_PROFILE_LABELS,
  createDefaultActivityMeasurementsFormState,
  groupActivitiesByType,
  validateAndBuildActivitySessionPayload,
} from "../../types/activity";
import { ActivityMetricsFields } from "./ActivityMetricsFields";
import { useBackOverlay } from "../../hooks/useBackOverlay";

interface ManualActivityLogModalProps {
  activities: ActivityDefinition[];
  initialActivity?: ActivityDefinition;
  onClose: () => void;
  onCreated: (session: ActivitySession) => void;
}

export function ManualActivityLogModal({
  activities,
  initialActivity,
  onClose,
  onCreated,
}: ManualActivityLogModalProps) {
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);

  const defaultSelected = initialActivity ?? activities[0];
  const [selectedSlug, setSelectedSlug] = useState<string>(
    defaultSelected?.slug ?? ""
  );
  const selectedActivity =
    activities.find((a) => a.slug === selectedSlug) ?? defaultSelected;

  const [form, setForm] = useState<ActivityMeasurementsFormState>(() =>
    createDefaultActivityMeasurementsFormState(defaultSelected)
  );
  const [errors, setErrors] = useState<Record<string, string>>({});

  const createManualMutation = useCreateManualActivitySession();

  useBackOverlay(true, onClose, {
    id: "manual-activity-log-modal",
    canDismiss: () => !createManualMutation.isPending,
  });

  useEffect(() => {
    const previousFocus =
      typeof document !== "undefined" &&
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    closeButtonRef.current?.focus();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !createManualMutation.isPending) {
        onClose();
      }
    };

    if (typeof window === "undefined") return;

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      previousFocus?.focus();
    };
  }, [createManualMutation.isPending, onClose]);

  const handleActivityChange = (nextSlug: string) => {
    setSelectedSlug(nextSlug);
    const nextDef = activities.find((a) => a.slug === nextSlug);
    setForm((prev) => {
      const defaults = createDefaultActivityMeasurementsFormState(nextDef);
      return {
        ...defaults,
        startedAtLocal: prev.startedAtLocal,
        durationMinutes: prev.durationMinutes,
        durationSecondsPart: prev.durationSecondsPart,
        notes: prev.notes,
      };
    });
    setErrors({});
    createManualMutation.reset();
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedActivity) {
      setErrors({ activitySlug: "Please select an activity" });
      return;
    }

    const result = validateAndBuildActivitySessionPayload({
      activity: selectedActivity,
      mode: "manual_log",
      form,
    });

    if (!result.ok) {
      setErrors(result.errors);
      return;
    }

    if (result.mode !== "manual_log") return;

    setErrors({});
    createManualMutation.mutate(result.payload, {
      onSuccess: (createdSession) => {
        onCreated(createdSession);
      },
    });
  };

  const grouped = groupActivitiesByType(activities);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 p-2 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="manual-log-dialog-title"
    >
      <div className="my-auto w-full max-w-2xl rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] shadow-xl overflow-hidden flex flex-col max-h-sheet-safe pb-[env(safe-area-inset-bottom,0px)]">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-[#E5E7EB] bg-[#F9FAFB] px-4 sm:px-5 py-3.5 sm:py-4 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-semibold text-cyan-700">
              <CalendarPlus size={14} /> Manual Historical Log
            </div>
            <h2
              id="manual-log-dialog-title"
              className="mt-1 text-lg font-bold text-[#111827] truncate"
            >
              Log Past Activity Session
            </h2>
          </div>

          <button
            ref={closeButtonRef}
            type="button"
            disabled={createManualMutation.isPending}
            onClick={onClose}
            aria-label="Close manual log dialog"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl p-2 text-[#6B7280] hover:bg-[#E5E7EB]/60 hover:text-[#111827] disabled:opacity-40 shrink-0"
          >
            <X size={20} />
          </button>
        </div>

        {/* Form */}
        <form
          onSubmit={handleSubmit}
          className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5"
        >
          {createManualMutation.isError && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-900 flex items-start justify-between gap-3"
            >
              <div className="flex items-start gap-2">
                <AlertCircle size={16} className="mt-0.5 shrink-0 text-red-600" />
                <div>
                  <p className="font-semibold">Unable to save manual activity log</p>
                  <p className="mt-0.5 text-red-700">
                    {getErrorMessage(createManualMutation.error)}
                  </p>
                </div>
              </div>
              <button
                type="submit"
                disabled={createManualMutation.isPending}
                className="inline-flex items-center gap-1 rounded-md border border-red-300 bg-white px-2.5 py-1 text-xs font-semibold text-red-800 hover:bg-red-100"
              >
                <RefreshCw size={12} /> Retry
              </button>
            </div>
          )}

          {/* Activity selector */}
          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <label
                htmlFor="manual-activity-select"
                className="text-xs font-semibold text-[#374151]"
              >
                Activity *
              </label>
              {selectedActivity && (
                <span className="text-[11px] font-medium text-[#6B7280]">
                  {TRACKING_PROFILE_LABELS[selectedActivity.trackingProfile]}
                </span>
              )}
            </div>
            <select
              id="manual-activity-select"
              value={selectedSlug}
              disabled={createManualMutation.isPending || activities.length === 0}
              onChange={(e) => handleActivityChange(e.target.value)}
              className="w-full rounded-lg border border-[#E5E7EB] bg-[#FFFFFF] px-3 py-2 text-sm text-[#111827] focus:border-cyan-500 focus:outline-none focus:ring-2 focus:ring-cyan-500"
            >
              {grouped.map((group) => (
                <optgroup key={group.activityType} label={group.label}>
                  {group.items.map((item) => (
                    <option key={item.slug} value={item.slug}>
                      {item.name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            {errors.activitySlug && (
              <p className="mt-1 text-xs text-red-600" role="alert">
                {errors.activitySlug}
              </p>
            )}
          </div>

          {selectedActivity && (
            <ActivityMetricsFields
              activity={selectedActivity}
              mode="manual_log"
              form={form}
              errors={errors}
              onChange={setForm}
              disabled={createManualMutation.isPending}
            />
          )}

          <div className="flex flex-wrap items-center justify-end gap-3 border-t border-[#E5E7EB] pt-4">
            <button
              type="button"
              disabled={createManualMutation.isPending}
              onClick={onClose}
              className="min-h-[44px] rounded-xl border border-[#D1D5DB] bg-white px-4 py-2 text-xs font-semibold text-[#374151] hover:bg-[#F3F4F6]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={createManualMutation.isPending || !selectedActivity}
              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-cyan-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-cyan-700 disabled:opacity-50"
            >
              <CalendarPlus size={16} />
              {createManualMutation.isPending
                ? "Saving Log..."
                : "Save Completed Activity"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
