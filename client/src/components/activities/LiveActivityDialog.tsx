import React, { useEffect, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, RefreshCw, Timer, X, XCircle } from "lucide-react";
import {
  useAbandonActivitySession,
  useCompleteActivitySession,
} from "../../hooks/useActivities";
import { getErrorMessage } from "../../services/api";
import {
  type ActivityDefinition,
  type ActivityMeasurementsFormState,
  type ActivitySession,
  type CompleteActivitySessionRequest,
  TRACKING_PROFILE_LABELS,
  createDefaultActivityMeasurementsFormState,
  validateAndBuildActivitySessionPayload,
} from "../../types/activity";
import { ActivityElapsedTimer } from "./ActivityElapsedTimer";
import { ActivityMetricsFields } from "./ActivityMetricsFields";
import { useBackOverlay } from "../../hooks/useBackOverlay";

interface LiveActivityDialogProps {
  session: ActivitySession;
  activityDefinition?: ActivityDefinition;
  initialAction?: "complete" | "abandon";
  onClose: () => void;
  onCompleted: (session: ActivitySession) => void;
  onAbandoned: (session: ActivitySession) => void;
}

export function LiveActivityDialog({
  session,
  activityDefinition,
  initialAction = "complete",
  onClose,
  onCompleted,
  onAbandoned,
}: LiveActivityDialogProps) {
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);

  const resolvedDefinition = activityDefinition ?? {
    slug: session.activitySlug,
    name: session.activityName,
    trackingProfile: session.trackingProfile,
    supportedMetrics:
      session.trackingProfile === "interval_cardio"
        ? (["duration", "intervals", "work_duration", "rest_duration"] as const)
        : session.trackingProfile === "round_based_conditioning"
        ? (["duration", "rounds", "work_duration", "rest_duration"] as const)
        : (["duration"] as const),
  };

  const [form, setForm] = useState<ActivityMeasurementsFormState>(() =>
    createDefaultActivityMeasurementsFormState({
      trackingProfile: resolvedDefinition.trackingProfile,
      supportedMetrics: [...resolvedDefinition.supportedMetrics],
    })
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pendingConfirmation, setPendingConfirmation] = useState<
    "complete" | "abandon" | null
  >(initialAction === "abandon" ? "abandon" : null);
  const [validatedPayload, setValidatedPayload] =
    useState<CompleteActivitySessionRequest | null>(null);

  const completeMutation = useCompleteActivitySession();
  const abandonMutation = useAbandonActivitySession();
  const isPending = completeMutation.isPending || abandonMutation.isPending;

  useBackOverlay(true, onClose, {
    id: `live-activity-${session.id}`,
    canDismiss: () => !isPending,
  });

  useEffect(() => {
    const previousFocus =
      typeof document !== "undefined" &&
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    closeButtonRef.current?.focus();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isPending) {
        onClose();
      }
    };

    if (typeof window === "undefined") return;

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      previousFocus?.focus();
    };
  }, [isPending, onClose]);

  const handleRequestComplete = (e: React.FormEvent) => {
    e.preventDefault();
    completeMutation.reset();
    abandonMutation.reset();

    const result = validateAndBuildActivitySessionPayload({
      activity: {
        slug: resolvedDefinition.slug,
        trackingProfile: resolvedDefinition.trackingProfile,
        supportedMetrics: [...resolvedDefinition.supportedMetrics],
      },
      mode: "live_complete",
      form,
    });

    if (!result.ok) {
      setErrors(result.errors);
      return;
    }

    if (result.mode !== "live_complete") return;

    setErrors({});
    setValidatedPayload(result.payload);
    setPendingConfirmation("complete");
  };

  const handleConfirmComplete = () => {
    if (!validatedPayload) return;
    completeMutation.mutate(
      { id: session.id, payload: validatedPayload },
      {
        onSuccess: (completedSession) => {
          onCompleted(completedSession);
        },
      }
    );
  };

  const handleConfirmAbandon = () => {
    const trimmedNotes = form.notes.trim();
    abandonMutation.mutate(
      {
        id: session.id,
        payload: trimmedNotes ? { notes: trimmedNotes } : {},
      },
      {
        onSuccess: (abandonedSession) => {
          onAbandoned(abandonedSession);
        },
      }
    );
  };

  const activeError = completeMutation.error || abandonMutation.error;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 p-2 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="live-activity-dialog-title"
    >
      <div className="my-auto w-full max-w-2xl rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] shadow-xl overflow-hidden flex flex-col max-h-sheet-safe pb-[env(safe-area-inset-bottom,0px)]">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-[#E5E7EB] bg-[#F9FAFB] px-4 sm:px-5 py-3.5 sm:py-4 shrink-0">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800">
                <Timer size={12} /> In Progress
              </span>
              <span className="text-xs font-medium text-[#6B7280]">
                {TRACKING_PROFILE_LABELS[session.trackingProfile]}
              </span>
            </div>
            <h2
              id="live-activity-dialog-title"
              className="mt-1 text-lg font-bold text-[#111827] truncate"
            >
              {session.activityName}
            </h2>
            <p className="mt-0.5 text-xs text-[#4B5563]">
              Started {new Date(session.startedAt).toLocaleString()} · Elapsed{" "}
              <ActivityElapsedTimer
                startedAt={session.startedAt}
                className="font-bold text-cyan-700"
              />
            </p>
          </div>

          <button
            ref={closeButtonRef}
            type="button"
            disabled={isPending}
            onClick={onClose}
            aria-label="Close live session dialog"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl p-2 text-[#6B7280] hover:bg-[#E5E7EB]/60 hover:text-[#111827] disabled:opacity-40 shrink-0"
          >
            <X size={20} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5">
          {activeError && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-900 flex items-start justify-between gap-3"
            >
              <div className="flex items-start gap-2">
                <AlertCircle size={16} className="mt-0.5 shrink-0 text-red-600" />
                <div>
                  <p className="font-semibold">Unable to update activity session</p>
                  <p className="mt-0.5 text-red-700">
                    {getErrorMessage(activeError)}
                  </p>
                </div>
              </div>
              {pendingConfirmation === "complete" && validatedPayload && (
                <button
                  type="button"
                  disabled={isPending}
                  onClick={handleConfirmComplete}
                  className="inline-flex items-center gap-1 rounded-md border border-red-300 bg-white px-2.5 py-1 text-xs font-semibold text-red-800 hover:bg-red-100"
                >
                  <RefreshCw size={12} /> Retry
                </button>
              )}
              {pendingConfirmation === "abandon" && (
                <button
                  type="button"
                  disabled={isPending}
                  onClick={handleConfirmAbandon}
                  className="inline-flex items-center gap-1 rounded-md border border-red-300 bg-white px-2.5 py-1 text-xs font-semibold text-red-800 hover:bg-red-100"
                >
                  <RefreshCw size={12} /> Retry
                </button>
              )}
            </div>
          )}

          {pendingConfirmation === "abandon" ? (
            <div className="rounded-xl border border-red-200 bg-red-50/70 p-4 space-y-3">
              <div className="flex items-start gap-2.5">
                <XCircle size={20} className="mt-0.5 shrink-0 text-red-600" />
                <div>
                  <h3 className="text-sm font-bold text-red-950">
                    Abandon {session.activityName}?
                  </h3>
                  <p className="mt-1 text-xs text-red-800">
                    Abandoned sessions cannot be completed later and are excluded
                    from your completed activity totals.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={isPending}
                  onClick={() => {
                    abandonMutation.reset();
                    setPendingConfirmation(null);
                  }}
                  className="rounded-lg border border-[#D1D5DB] bg-white px-4 py-2 text-xs font-semibold text-[#374151] hover:bg-[#F3F4F6]"
                >
                  Keep Session Active
                </button>
                <button
                  type="button"
                  disabled={isPending}
                  onClick={handleConfirmAbandon}
                  className="rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                >
                  {abandonMutation.isPending ? "Abandoning..." : "Confirm Abandon"}
                </button>
              </div>
            </div>
          ) : pendingConfirmation === "complete" ? (
            <div className="rounded-xl border border-cyan-200 bg-cyan-50/70 p-4 space-y-3">
              <div className="flex items-start gap-2.5">
                <CheckCircle2
                  size={20}
                  className="mt-0.5 shrink-0 text-cyan-700"
                />
                <div>
                  <h3 className="text-sm font-bold text-[#111827]">
                    Confirm Session Completion
                  </h3>
                  <p className="mt-1 text-xs text-[#4B5563]">
                    Final elapsed duration will be locked by the server when saved.
                    Completed sessions cannot be edited afterward.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={isPending}
                  onClick={() => {
                    completeMutation.reset();
                    setPendingConfirmation(null);
                  }}
                  className="rounded-lg border border-[#D1D5DB] bg-white px-4 py-2 text-xs font-semibold text-[#374151] hover:bg-[#F3F4F6]"
                >
                  Back to Edit
                </button>
                <button
                  type="button"
                  disabled={isPending}
                  onClick={handleConfirmComplete}
                  className="rounded-lg bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-700 disabled:opacity-50"
                >
                  {completeMutation.isPending
                    ? "Completing..."
                    : "Confirm Complete"}
                </button>
              </div>
            </div>
          ) : (
            <form
              id="live-complete-form"
              onSubmit={handleRequestComplete}
              className="space-y-5"
            >
              <ActivityMetricsFields
                activity={{
                  slug: resolvedDefinition.slug,
                  name: resolvedDefinition.name,
                  trackingProfile: resolvedDefinition.trackingProfile,
                  supportedMetrics: [...resolvedDefinition.supportedMetrics],
                }}
                mode="live_complete"
                form={form}
                errors={errors}
                onChange={setForm}
                disabled={isPending}
              />

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E5E7EB] pt-4">
                <button
                  type="button"
                  disabled={isPending}
                  onClick={() => {
                    completeMutation.reset();
                    setPendingConfirmation("abandon");
                  }}
                  className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-white px-4 py-2 text-xs font-semibold text-red-700 hover:bg-red-50"
                >
                  <XCircle size={14} /> Abandon Session
                </button>

                <button
                  type="submit"
                  disabled={isPending}
                  className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-cyan-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-cyan-700 disabled:opacity-50"
                >
                  <CheckCircle2 size={16} /> Review &amp; Complete
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
