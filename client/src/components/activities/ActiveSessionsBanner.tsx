import { AlertCircle, CheckCircle2, RefreshCw, Timer, XCircle } from "lucide-react";
import { getErrorMessage } from "../../services/api";
import {
  ACTIVITY_TYPE_LABELS,
  type ActivitySession,
  TRACKING_PROFILE_LABELS,
} from "../../types/activity";
import { ActivityElapsedTimer } from "./ActivityElapsedTimer";

interface ActiveSessionsBannerProps {
  sessions: ActivitySession[];
  isLoading: boolean;
  isError: boolean;
  error?: unknown;
  onRetry: () => void;
  onOpenComplete: (session: ActivitySession) => void;
  onOpenAbandon: (session: ActivitySession) => void;
}

export function ActiveSessionsBanner({
  sessions,
  isLoading,
  isError,
  error,
  onRetry,
  onOpenComplete,
  onOpenAbandon,
}: ActiveSessionsBannerProps) {
  if (isLoading) {
    return (
      <div
        aria-label="Checking active activity sessions"
        className="rounded-xl border border-[#E5E7EB] bg-[#FFFFFF] p-4 shadow-sm animate-pulse"
      >
        <div className="h-4 w-44 rounded bg-[#E5E7EB] mb-2" />
        <div className="h-8 w-56 rounded bg-[#F3F4F6]" />
      </div>
    );
  }

  if (isError) {
    return (
      <div
        role="alert"
        className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="flex items-start gap-2.5">
          <AlertCircle size={18} className="mt-0.5 shrink-0 text-amber-600" />
          <div>
            <p className="font-semibold">Could not restore active sessions</p>
            <p className="text-xs text-amber-800 mt-0.5">
              {getErrorMessage(error)}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 self-start sm:self-auto"
        >
          <RefreshCw size={14} /> Retry
        </button>
      </div>
    );
  }

  if (sessions.length === 0) {
    return null;
  }

  return (
    <section
      aria-labelledby="active-sessions-heading"
      className="space-y-3"
    >
      <div className="flex items-center gap-2">
        <span className="h-2.5 w-2.5 rounded-full bg-emerald-500 animate-pulse" />
        <h2
          id="active-sessions-heading"
          className="text-sm font-bold uppercase tracking-wider text-[#111827]"
        >
          Active Sessions ({sessions.length})
        </h2>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {sessions.map((session) => (
          <div
            key={session.id}
            data-active-session-id={session.id}
            className="relative overflow-hidden rounded-xl border border-cyan-200 bg-[#FFFFFF] p-4 shadow-sm min-w-0"
          >
            <div className="absolute left-0 top-0 h-full w-1 bg-cyan-600" />
            <div className="pl-2 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between min-w-0">
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <h3 className="text-base font-bold text-[#111827] min-w-0 break-words">
                    {session.activityName}
                  </h3>
                  <span className="rounded-full bg-cyan-50 px-2 py-0.5 text-[11px] font-semibold text-cyan-800 max-w-full break-words">
                    {ACTIVITY_TYPE_LABELS[session.activityType]} ·{" "}
                    {TRACKING_PROFILE_LABELS[session.trackingProfile]}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-3 text-xs text-[#4B5563]">
                  <span className="inline-flex flex-wrap items-center gap-1.5 font-semibold text-[#111827]">
                    <Timer size={14} className="text-cyan-600 shrink-0" />
                    Elapsed:{" "}
                    <ActivityElapsedTimer
                      startedAt={session.startedAt}
                      className="text-sm font-bold text-cyan-700"
                    />
                  </span>
                  <span>
                    Started{" "}
                    {new Date(session.startedAt).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={() => onOpenComplete(session)}
                  className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-cyan-600 px-3 py-2 text-xs font-semibold text-white hover:bg-cyan-700"
                >
                  <CheckCircle2 size={14} className="shrink-0" /> Complete
                </button>
                <button
                  type="button"
                  onClick={() => onOpenAbandon(session)}
                  className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-50"
                >
                  <XCircle size={14} className="shrink-0" /> Abandon
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
