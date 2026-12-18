import { useCallback, useState } from "react";
import { CalendarPlus, CheckCircle2, Eye, Sparkles, X } from "lucide-react";
import toast from "react-hot-toast";
import { ActiveSessionsBanner } from "../components/activities/ActiveSessionsBanner";
import { ActivityCatalogSection } from "../components/activities/ActivityCatalogSection";
import { ActivityHistorySection } from "../components/activities/ActivityHistorySection";
import { ActivitySessionDetailModal } from "../components/activities/ActivitySessionDetailModal";
import { LiveActivityDialog } from "../components/activities/LiveActivityDialog";
import { ManualActivityLogModal } from "../components/activities/ManualActivityLogModal";
import {
  useActivityCatalog,
  useInProgressActivitySessions,
  useStartActivitySession,
} from "../hooks/useActivities";
import { getErrorMessage } from "../services/api";
import {
  type ActivityDefinition,
  type ActivitySession,
  formatDistanceMeters,
  formatDurationHuman,
  formatPaceSecondsPerKm,
} from "../types/activity";

export function ActivitiesPage() {
  const [liveDialogState, setLiveDialogState] = useState<{
    session: ActivitySession;
    action: "complete" | "abandon";
  } | null>(null);
  const [manualModalState, setManualModalState] = useState<{
    open: boolean;
    initialActivity?: ActivityDefinition;
  }>({ open: false });
  const [detailModalSession, setDetailModalSession] =
    useState<ActivitySession | null>(null);
  const [recentCompletedSummary, setRecentCompletedSummary] =
    useState<ActivitySession | null>(null);
  const [startingActivitySlug, setStartingActivitySlug] = useState<string | null>(
    null
  );

  const fullCatalogQuery = useActivityCatalog({
    activityType: "",
    trackingProfile: "",
    q: "",
    page: 1,
    limit: 50,
  });
  const catalogActivities = fullCatalogQuery.data?.activities ?? [];

  const inProgressQuery = useInProgressActivitySessions();
  const inProgressSessions = inProgressQuery.data?.sessions ?? [];

  const startMutation = useStartActivitySession();

  const handleStartActivity = (activity: ActivityDefinition) => {
    setStartingActivitySlug(activity.slug);
    startMutation.mutate(
      { activitySlug: activity.slug },
      {
        onSuccess: (createdSession) => {
          setStartingActivitySlug(null);
          toast.success(`Started ${createdSession.activityName}`);
          setLiveDialogState({ session: createdSession, action: "complete" });
        },
        onError: (err) => {
          setStartingActivitySlug(null);
          toast.error(getErrorMessage(err));
        },
      }
    );
  };

  const handleOpenManualLog = (activity?: ActivityDefinition) => {
    setManualModalState({ open: true, initialActivity: activity });
  };

  const handleCloseLiveDialog = useCallback(() => {
    setLiveDialogState(null);
  }, []);

  const handleCloseManualModal = useCallback(() => {
    setManualModalState({ open: false });
  }, []);

  const handleCloseDetailModal = useCallback(() => {
    setDetailModalSession(null);
  }, []);

  const activeDefinitionForDialog = liveDialogState
    ? catalogActivities.find(
        (a) => a.slug === liveDialogState.session.activitySlug
      )
    : undefined;

  return (
    <div className="mx-auto max-w-6xl space-y-6 sm:space-y-8">
      {/* Header */}
      <header className="pt-2 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-[#111827]">Activities</h1>
          <p className="mt-1 text-sm text-[#4B5563]">
            Track cardio, mobility, and conditioning sessions with live timers or manual logs.
          </p>
          <p className="mt-1 inline-flex items-center gap-1.5 text-xs text-[#6B7280]">
            <Sparkles size={13} className="text-cyan-600" />
            Manual & live server-clock tracking active now; native GPS & health sensors come in a future update.
          </p>
        </div>

        <button
          type="button"
          onClick={() => handleOpenManualLog()}
          disabled={catalogActivities.length === 0}
          className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-cyan-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-cyan-700 disabled:opacity-50 self-start sm:self-auto"
        >
          <CalendarPlus size={18} />
          Log Past Activity
        </button>
      </header>

      {/* Post-completion Summary Banner */}
      {recentCompletedSummary && (
        <div
          data-testid="completion-summary-banner"
          className="rounded-xl border border-emerald-200 bg-emerald-50/80 p-4 shadow-sm flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-3">
            <CheckCircle2
              size={22}
              className="mt-0.5 shrink-0 text-emerald-600"
            />
            <div>
              <h2 className="text-sm font-bold text-emerald-950">
                {recentCompletedSummary.activityName} Saved
              </h2>
              <div className="mt-1 flex flex-wrap gap-3 text-xs text-emerald-900">
                {recentCompletedSummary.durationSeconds !== null && (
                  <span>
                    Duration:{" "}
                    <strong>
                      {formatDurationHuman(
                        recentCompletedSummary.durationSeconds
                      )}
                    </strong>
                  </span>
                )}
                {recentCompletedSummary.metrics?.distanceMeters !==
                  undefined && (
                  <span>
                    Distance:{" "}
                    <strong>
                      {formatDistanceMeters(
                        recentCompletedSummary.metrics.distanceMeters
                      )}
                    </strong>
                  </span>
                )}
                {recentCompletedSummary.derivedMetrics
                  ?.averagePaceSecondsPerKm !== undefined && (
                  <span>
                    Pace:{" "}
                    <strong>
                      {formatPaceSecondsPerKm(
                        recentCompletedSummary.derivedMetrics
                          .averagePaceSecondsPerKm
                      )}
                    </strong>
                  </span>
                )}
                {(recentCompletedSummary.derivedMetrics?.intervalCount ??
                  recentCompletedSummary.intervals?.length) !== undefined && (
                  <span>
                    Intervals:{" "}
                    <strong>
                      {recentCompletedSummary.derivedMetrics?.intervalCount ??
                        recentCompletedSummary.intervals?.length}
                    </strong>
                  </span>
                )}
                {(recentCompletedSummary.derivedMetrics?.roundCount ??
                  recentCompletedSummary.rounds?.length) !== undefined && (
                  <span>
                    Rounds:{" "}
                    <strong>
                      {recentCompletedSummary.derivedMetrics?.roundCount ??
                        recentCompletedSummary.rounds?.length}
                    </strong>
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 self-end sm:self-center">
            <button
              type="button"
              onClick={() => setDetailModalSession(recentCompletedSummary)}
              className="min-h-[44px] inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-white px-3.5 py-2 text-xs font-semibold text-emerald-900 hover:bg-emerald-100"
            >
              <Eye size={14} /> View Summary
            </button>
            <button
              type="button"
              onClick={() => setRecentCompletedSummary(null)}
              aria-label="Dismiss completion summary"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg p-2 text-emerald-700 hover:bg-emerald-100"
            >
              <X size={16} />
            </button>
          </div>
        </div>
      )}

      {/* Active / In-Progress Sessions */}
      <ActiveSessionsBanner
        sessions={inProgressSessions}
        isLoading={inProgressQuery.isLoading}
        isError={inProgressQuery.isError}
        error={inProgressQuery.error}
        onRetry={() => inProgressQuery.refetch()}
        onOpenComplete={(session) =>
          setLiveDialogState({ session, action: "complete" })
        }
        onOpenAbandon={(session) =>
          setLiveDialogState({ session, action: "abandon" })
        }
      />

      {/* Catalogue */}
      <ActivityCatalogSection
        onStartActivity={handleStartActivity}
        onLogManualActivity={(activity) => handleOpenManualLog(activity)}
        startingActivitySlug={startingActivitySlug}
      />

      {/* History */}
      <ActivityHistorySection
        activities={catalogActivities}
        onSelectSession={(session) => setDetailModalSession(session)}
      />

      {/* Dialogs */}
      {liveDialogState && (
        <LiveActivityDialog
          key={liveDialogState.session.id}
          session={liveDialogState.session}
          activityDefinition={activeDefinitionForDialog}
          initialAction={liveDialogState.action}
          onClose={handleCloseLiveDialog}
          onCompleted={(completedSession) => {
            setLiveDialogState(null);
            setRecentCompletedSummary(completedSession);
            toast.success(`${completedSession.activityName} completed`);
          }}
          onAbandoned={(abandonedSession) => {
            setLiveDialogState(null);
            toast.success(`${abandonedSession.activityName} abandoned`);
          }}
        />
      )}

      {manualModalState.open && (
        <ManualActivityLogModal
          key={manualModalState.initialActivity?.slug ?? "manual-custom"}
          activities={catalogActivities}
          initialActivity={manualModalState.initialActivity}
          onClose={handleCloseManualModal}
          onCreated={(createdSession) => {
            setManualModalState({ open: false });
            setRecentCompletedSummary(createdSession);
            toast.success(`Logged ${createdSession.activityName}`);
          }}
        />
      )}

      {detailModalSession && (
        <ActivitySessionDetailModal
          key={detailModalSession.id}
          sessionId={detailModalSession.id}
          initialSession={detailModalSession}
          onClose={handleCloseDetailModal}
        />
      )}
    </div>
  );
}

export default ActivitiesPage;
