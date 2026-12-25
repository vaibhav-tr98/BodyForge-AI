import { useEffect, useRef } from "react";
import { AlertCircle, RefreshCw, X } from "lucide-react";
import { useActivitySessionDetail } from "../../hooks/useActivities";
import { useBackOverlay } from "../../hooks/useBackOverlay";
import { getErrorMessage } from "../../services/api";
import {
  ACTIVITY_TYPE_LABELS,
  type ActivitySession,
  SESSION_STATUS_LABELS,
  TRACKING_PROFILE_LABELS,
  formatDistanceMeters,
  formatDurationHuman,
  formatPaceSecondsPerKm,
  formatSpeedMetersPerSecond,
} from "../../types/activity";

interface ActivitySessionDetailModalProps {
  sessionId: string;
  initialSession?: ActivitySession;
  onClose: () => void;
}

export function ActivitySessionDetailModal({
  sessionId,
  initialSession,
  onClose,
}: ActivitySessionDetailModalProps) {
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const { data, isLoading, isError, error, refetch } =
    useActivitySessionDetail(sessionId);

  const session = data ?? initialSession;

  useBackOverlay(true, onClose, { id: `activity-detail-${sessionId}` });

  useEffect(() => {
    const previousFocus =
      typeof document !== "undefined" &&
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    closeButtonRef.current?.focus();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };

    if (typeof window === "undefined") return;

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      previousFocus?.focus();
    };
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 p-2 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="session-detail-dialog-title"
    >
      <div className="my-auto w-full max-w-2xl rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] shadow-xl overflow-hidden flex flex-col max-h-sheet-safe pb-[env(safe-area-inset-bottom,0px)]">
        <div className="flex items-start justify-between gap-4 border-b border-[#E5E7EB] bg-[#F9FAFB] px-4 sm:px-5 py-3.5 sm:py-4 shrink-0">
          <div className="min-w-0">
            {session ? (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                      session.status === "completed"
                        ? "bg-emerald-100 text-emerald-800"
                        : session.status === "abandoned"
                        ? "bg-slate-200 text-slate-700"
                        : "bg-cyan-100 text-cyan-800"
                    }`}
                  >
                    {SESSION_STATUS_LABELS[session.status]}
                  </span>
                  <span className="text-xs font-medium text-[#6B7280]">
                    {ACTIVITY_TYPE_LABELS[session.activityType]} ·{" "}
                    {TRACKING_PROFILE_LABELS[session.trackingProfile]}
                  </span>
                </div>
                <h2
                  id="session-detail-dialog-title"
                  className="mt-1 text-lg font-bold text-[#111827] break-words leading-snug"
                >
                  {session.activityName}
                </h2>
              </>
            ) : (
              <h2
                id="session-detail-dialog-title"
                className="text-lg font-bold text-[#111827]"
              >
                Activity Session Details
              </h2>
            )}
          </div>

          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close session detail modal"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl p-2 text-[#6B7280] hover:bg-[#E5E7EB]/60 hover:text-[#111827] shrink-0"
          >
            <X size={20} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5">
          {isLoading && !session ? (
            <div className="space-y-3 animate-pulse">
              <div className="h-5 w-48 rounded bg-[#E5E7EB]" />
              <div className="h-24 w-full rounded-xl bg-[#F3F4F6]" />
            </div>
          ) : isError && !session ? (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-900 flex items-center justify-between gap-3"
            >
              <div className="flex items-start gap-2">
                <AlertCircle size={16} className="mt-0.5 text-red-600" />
                <div>
                  <p className="font-semibold">Failed to load session details</p>
                  <p className="mt-0.5 text-red-700">{getErrorMessage(error)}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => refetch()}
                className="inline-flex items-center gap-1 rounded-md border border-red-300 bg-white px-2.5 py-1 font-semibold text-red-800 hover:bg-red-100"
              >
                <RefreshCw size={12} /> Retry
              </button>
            </div>
          ) : session ? (
            <>
              {/* Metadata grid */}
              <div className="grid grid-cols-2 gap-3 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-4 text-xs sm:grid-cols-3">
                <div>
                  <p className="text-[#6B7280]">Started</p>
                  <p className="mt-0.5 font-semibold text-[#111827]">
                    {new Date(session.startedAt).toLocaleString()}
                  </p>
                </div>
                {session.completedAt && (
                  <div>
                    <p className="text-[#6B7280]">Completed</p>
                    <p className="mt-0.5 font-semibold text-[#111827]">
                      {new Date(session.completedAt).toLocaleString()}
                    </p>
                  </div>
                )}
                {session.abandonedAt && (
                  <div>
                    <p className="text-[#6B7280]">Abandoned</p>
                    <p className="mt-0.5 font-semibold text-[#111827]">
                      {new Date(session.abandonedAt).toLocaleString()}
                    </p>
                  </div>
                )}
                {session.durationSeconds !== null && (
                  <div>
                    <p className="text-[#6B7280]">Duration</p>
                    <p className="mt-0.5 font-semibold text-[#111827]">
                      {formatDurationHuman(session.durationSeconds)} (
                      {session.durationSeconds}s)
                    </p>
                  </div>
                )}
                <div>
                  <p className="text-[#6B7280]">Entry Mode</p>
                  <p className="mt-0.5 font-semibold text-[#111827]">
                    {session.entryMode === "live" ? "Live Timer" : "Manual Log"}
                  </p>
                </div>
                <div>
                  <p className="text-[#6B7280]">Source</p>
                  <p className="mt-0.5 font-semibold text-[#111827] capitalize">
                    {session.recordingSource}
                  </p>
                </div>
                <div>
                  <p className="text-[#6B7280]">Snapshot Slug</p>
                  <p className="mt-0.5 font-mono text-[11px] font-semibold text-[#111827]">
                    {session.activitySlug}
                  </p>
                </div>
              </div>

              {/* Measurements & Backend-Derived Metrics */}
              {(session.metrics || session.derivedMetrics) && (
                <div className="space-y-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[#4B5563]">
                    Measurements & Derived Summary
                  </h3>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    {session.metrics?.distanceMeters !== undefined && (
                      <div className="rounded-lg border border-[#E5E7EB] p-3">
                        <p className="text-[11px] text-[#6B7280]">Distance</p>
                        <p className="text-sm font-bold text-[#111827]">
                          {formatDistanceMeters(session.metrics.distanceMeters)}
                        </p>
                      </div>
                    )}
                    {session.metrics?.steps !== undefined && (
                      <div className="rounded-lg border border-[#E5E7EB] p-3">
                        <p className="text-[11px] text-[#6B7280]">Steps</p>
                        <p className="text-sm font-bold text-[#111827]">
                          {session.metrics.steps.toLocaleString()}
                        </p>
                      </div>
                    )}
                    {session.derivedMetrics?.averagePaceSecondsPerKm !==
                      undefined && (
                      <div className="rounded-lg border border-[#E5E7EB] p-3">
                        <p className="text-[11px] text-[#6B7280]">Avg Pace</p>
                        <p className="text-sm font-bold text-cyan-700">
                          {formatPaceSecondsPerKm(
                            session.derivedMetrics.averagePaceSecondsPerKm
                          )}
                        </p>
                      </div>
                    )}
                    {session.derivedMetrics?.averageSpeedMetersPerSecond !==
                      undefined && (
                      <div className="rounded-lg border border-[#E5E7EB] p-3">
                        <p className="text-[11px] text-[#6B7280]">Avg Speed</p>
                        <p className="text-sm font-bold text-cyan-700">
                          {formatSpeedMetersPerSecond(
                            session.derivedMetrics.averageSpeedMetersPerSecond
                          )}
                        </p>
                      </div>
                    )}
                    {session.metrics?.elevationGainMeters !== undefined && (
                      <div className="rounded-lg border border-[#E5E7EB] p-3">
                        <p className="text-[11px] text-[#6B7280]">Elevation</p>
                        <p className="text-sm font-bold text-[#111827]">
                          {session.metrics.elevationGainMeters} m
                        </p>
                      </div>
                    )}
                    {session.metrics?.averageCadencePerMinute !== undefined && (
                      <div className="rounded-lg border border-[#E5E7EB] p-3">
                        <p className="text-[11px] text-[#6B7280]">Cadence</p>
                        <p className="text-sm font-bold text-[#111827]">
                          {session.metrics.averageCadencePerMinute} /min
                        </p>
                      </div>
                    )}
                    {session.metrics?.averageHeartRateBpm !== undefined && (
                      <div className="rounded-lg border border-[#E5E7EB] p-3">
                        <p className="text-[11px] text-[#6B7280]">Avg Heart Rate</p>
                        <p className="text-sm font-bold text-[#111827]">
                          {session.metrics.averageHeartRateBpm} bpm
                        </p>
                      </div>
                    )}
                    {session.metrics?.maximumHeartRateBpm !== undefined && (
                      <div className="rounded-lg border border-[#E5E7EB] p-3">
                        <p className="text-[11px] text-[#6B7280]">Max Heart Rate</p>
                        <p className="text-sm font-bold text-[#111827]">
                          {session.metrics.maximumHeartRateBpm} bpm
                        </p>
                      </div>
                    )}
                    {session.metrics?.perceivedExertion !== undefined && (
                      <div className="rounded-lg border border-[#E5E7EB] p-3">
                        <p className="text-[11px] text-[#6B7280]">Perceived Exertion</p>
                        <p className="text-sm font-bold text-[#111827]">
                          {session.metrics.perceivedExertion}/10
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Interval breakdown */}
              {session.intervals && session.intervals.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[#4B5563]">
                      Intervals ({session.derivedMetrics?.intervalCount ?? session.intervals.length})
                    </h3>
                    {session.derivedMetrics?.totalWorkDurationSeconds !== undefined && (
                      <span className="text-xs text-[#6B7280]">
                        Work {formatDurationHuman(session.derivedMetrics.totalWorkDurationSeconds)} · Rest{" "}
                        {formatDurationHuman(session.derivedMetrics.totalRestDurationSeconds)}
                      </span>
                    )}
                  </div>
                  <div className="divide-y divide-[#E5E7EB] rounded-xl border border-[#E5E7EB]">
                    {session.intervals.map((interval) => (
                      <div
                        key={interval.sequence}
                        className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                      >
                        <span className="font-semibold text-[#111827]">
                          Interval #{interval.sequence}
                        </span>
                        <div className="flex flex-wrap gap-3 text-[#4B5563]">
                          <span>Work: {interval.workDurationSeconds}s</span>
                          <span>Rest: {interval.restDurationSeconds}s</span>
                          {interval.distanceMeters !== undefined && (
                            <span>
                              Distance: {formatDistanceMeters(interval.distanceMeters)}
                            </span>
                          )}
                          {interval.perceivedExertion !== undefined && (
                            <span>RPE: {interval.perceivedExertion}/10</span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Round breakdown */}
              {session.rounds && session.rounds.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[#4B5563]">
                      Rounds ({session.derivedMetrics?.roundCount ?? session.rounds.length})
                    </h3>
                    {session.derivedMetrics?.totalRoundDurationSeconds !== undefined && (
                      <span className="text-xs text-[#6B7280]">
                        Total Work{" "}
                        {formatDurationHuman(
                          session.derivedMetrics.totalRoundDurationSeconds
                        )}
                      </span>
                    )}
                  </div>
                  <div className="divide-y divide-[#E5E7EB] rounded-xl border border-[#E5E7EB]">
                    {session.rounds.map((round) => (
                      <div
                        key={round.sequence}
                        className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                      >
                        <span className="font-semibold text-[#111827]">
                          Round #{round.sequence}
                        </span>
                        <div className="flex flex-wrap gap-3 text-[#4B5563]">
                          <span>Duration: {round.durationSeconds}s</span>
                          {round.restDurationSeconds !== undefined && (
                            <span>Rest: {round.restDurationSeconds}s</span>
                          )}
                          {round.perceivedExertion !== undefined && (
                            <span>RPE: {round.perceivedExertion}/10</span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {session.notes && (
                <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-3.5">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[#4B5563]">
                    Notes
                  </h3>
                  <p className="mt-1 text-sm text-[#111827] whitespace-pre-wrap">
                    {session.notes}
                  </p>
                </div>
              )}
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
