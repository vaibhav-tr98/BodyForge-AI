import { useState } from "react";
import {
  AlertCircle,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Eye,
  Filter,
  Footprints,
  Gauge,
  RefreshCw,
} from "lucide-react";
import { useActivitySessionHistory } from "../../hooks/useActivities";
import { getErrorMessage } from "../../services/api";
import {
  ACTIVITY_TYPE_LABELS,
  type ActivityDefinition,
  type ActivitySession,
  type ActivitySessionStatus,
  CATALOG_ACTIVITY_TYPES,
  type CatalogActivityType,
  SESSION_STATUS_LABELS,
  formatDistanceMeters,
  formatDurationHuman,
  formatPaceSecondsPerKm,
  formatSpeedMetersPerSecond,
} from "../../types/activity";

interface ActivityHistorySectionProps {
  activities: ActivityDefinition[];
  onSelectSession: (session: ActivitySession) => void;
}

export function ActivityHistorySection({
  activities,
  onSelectSession,
}: ActivityHistorySectionProps) {
  const [activityType, setActivityType] = useState<CatalogActivityType | "">("");
  const [activitySlug, setActivitySlug] = useState("");
  const [status, setStatus] = useState<ActivitySessionStatus | "">("completed");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [page, setPage] = useState(1);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  const activeFilterCount =
    (activityType ? 1 : 0) +
    (activitySlug ? 1 : 0) +
    (status !== "completed" ? 1 : 0) +
    (fromDate ? 1 : 0) +
    (toDate ? 1 : 0);

  const dateRangeInvalid =
    Boolean(fromDate && toDate) && fromDate > toDate;

  const { data, isLoading, isError, error, refetch } =
    useActivitySessionHistory({
      activityType,
      activitySlug,
      status,
      from: dateRangeInvalid ? "" : fromDate,
      to: dateRangeInvalid ? "" : toDate,
      page,
      limit: 10,
    });

  const sessions = data?.sessions ?? [];
  const total = data?.total ?? 0;
  const totalPages = Math.max(1, data?.totalPages ?? 1);

  const resetFilters = () => {
    setActivityType("");
    setActivitySlug("");
    setStatus("completed");
    setFromDate("");
    setToDate("");
    setPage(1);
  };

  return (
    <section
      aria-labelledby="activity-history-heading"
      className="space-y-4"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2
            id="activity-history-heading"
            className="text-lg font-bold text-[#111827]"
          >
            Activity History
          </h2>
          <p className="text-xs text-[#6B7280] mt-0.5">
            {status === "completed"
              ? `${total} completed ${total === 1 ? "session" : "sessions"}`
              : status === "abandoned"
              ? `${total} abandoned ${total === 1 ? "session" : "sessions"} (excluded from completed totals)`
              : `${total} matching ${total === 1 ? "session" : "sessions"}`}
          </p>
        </div>

        {/* Status tabs */}
        <div
          className="inline-flex flex-wrap rounded-xl border border-[#E5E7EB] bg-[#FFFFFF] p-1 self-start"
          role="group"
          aria-label="Filter history by status"
        >
          {(
            [
              { value: "completed", label: "Completed" },
              { value: "abandoned", label: "Abandoned" },
              { value: "", label: "All" },
            ] as const
          ).map((option) => {
            const active = status === option.value;
            return (
              <button
                key={option.label}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setStatus(option.value);
                  setPage(1);
                }}
                className={`min-h-[40px] rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                  active
                    ? "bg-cyan-600 text-white"
                    : "text-[#4B5563] hover:text-[#111827]"
                }`}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Mobile Filter Toggle & Active Summary */}
      <div className="flex items-center justify-between gap-2 sm:hidden">
        <button
          type="button"
          onClick={() => setMobileFiltersOpen((prev) => !prev)}
          aria-expanded={mobileFiltersOpen}
          aria-controls="activity-history-filters"
          data-testid="toggle-activity-filters"
          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#E5E7EB] bg-[#FFFFFF] px-3.5 py-2 text-xs font-semibold text-[#111827] shadow-2xs hover:bg-[#F9FAFB] focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
        >
          <Filter size={14} className="text-cyan-600" aria-hidden="true" />
          <span>Filters</span>
          {activeFilterCount > 0 && (
            <span
              data-testid="active-filter-count"
              className="inline-flex items-center justify-center rounded-full bg-cyan-600 px-2 py-0.5 text-[10px] font-bold text-white"
            >
              {activeFilterCount}
            </span>
          )}
          {mobileFiltersOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </button>

        {activeFilterCount > 0 && (
          <button
            type="button"
            onClick={resetFilters}
            data-testid="mobile-reset-filters"
            className="min-h-[44px] rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3 py-2 text-xs font-semibold text-[#374151] hover:bg-[#F3F4F6] focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
          >
            Reset Filters ({activeFilterCount})
          </button>
        )}
      </div>

      {/* Filters bar */}
      <div
        id="activity-history-filters"
        className={`${
          mobileFiltersOpen ? "grid" : "hidden"
        } sm:grid grid-cols-1 gap-3 rounded-xl border border-[#E5E7EB] bg-[#FFFFFF] p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-5`}
      >
        <div>
          <label
            htmlFor="history-filter-type"
            className="mb-1 block text-[11px] font-semibold text-[#4B5563]"
          >
            Activity Type
          </label>
          <select
            id="history-filter-type"
            value={activityType}
            onChange={(e) => {
              setActivityType(e.target.value as CatalogActivityType | "");
              setPage(1);
            }}
            className="w-full min-h-[44px] rounded-xl border border-[#E5E7EB] bg-white px-3 py-2 text-xs text-[#111827] focus:border-cyan-500 focus:outline-none"
          >
            <option value="">All Types</option>
            {CATALOG_ACTIVITY_TYPES.map((t) => (
              <option key={t} value={t}>
                {ACTIVITY_TYPE_LABELS[t]}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor="history-filter-activity"
            className="mb-1 block text-[11px] font-semibold text-[#4B5563]"
          >
            Activity
          </label>
          <select
            id="history-filter-activity"
            value={activitySlug}
            onChange={(e) => {
              setActivitySlug(e.target.value);
              setPage(1);
            }}
            className="w-full min-h-[44px] rounded-xl border border-[#E5E7EB] bg-white px-3 py-2 text-xs text-[#111827] focus:border-cyan-500 focus:outline-none"
          >
            <option value="">All Activities</option>
            {activities
              .filter((a) => !activityType || a.activityType === activityType)
              .map((a) => (
                <option key={a.slug} value={a.slug}>
                  {a.name}
                </option>
              ))}
          </select>
        </div>

        <div>
          <label
            htmlFor="history-filter-from"
            className="mb-1 block text-[11px] font-semibold text-[#4B5563]"
          >
            From Date
          </label>
          <input
            id="history-filter-from"
            type="date"
            value={fromDate}
            onChange={(e) => {
              setFromDate(e.target.value);
              setPage(1);
            }}
            className="w-full min-h-[44px] rounded-xl border border-[#E5E7EB] bg-white px-3 py-2 text-xs text-[#111827] focus:border-cyan-500 focus:outline-none"
          />
        </div>

        <div>
          <label
            htmlFor="history-filter-to"
            className="mb-1 block text-[11px] font-semibold text-[#4B5563]"
          >
            To Date
          </label>
          <input
            id="history-filter-to"
            type="date"
            value={toDate}
            onChange={(e) => {
              setToDate(e.target.value);
              setPage(1);
            }}
            className="w-full min-h-[44px] rounded-xl border border-[#E5E7EB] bg-white px-3 py-2 text-xs text-[#111827] focus:border-cyan-500 focus:outline-none"
          />
        </div>

        <div className="flex items-end">
          <button
            type="button"
            onClick={resetFilters}
            className="w-full min-h-[44px] rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3 py-2 text-xs font-semibold text-[#374151] hover:bg-[#F3F4F6]"
          >
            Reset Filters
          </button>
        </div>
      </div>

      {dateRangeInvalid && (
        <p className="text-xs text-red-600" role="alert">
          From date must be on or before To date.
        </p>
      )}

      {/* Results */}
      {isLoading ? (
        <div className="space-y-3" aria-label="Loading activity history">
          {Array.from({ length: 3 }, (_, idx) => (
            <div
              key={idx}
              className="rounded-xl border border-[#E5E7EB] bg-[#FFFFFF] p-4 shadow-sm animate-pulse space-y-2"
            >
              <div className="h-4 w-40 rounded bg-[#E5E7EB]" />
              <div className="h-4 w-64 rounded bg-[#F3F4F6]" />
            </div>
          ))}
        </div>
      ) : isError ? (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle size={18} className="mt-0.5 shrink-0 text-red-600" />
            <div>
              <p className="font-semibold">Unable to load activity history</p>
              <p className="text-xs text-red-700 mt-0.5">
                {getErrorMessage(error)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => refetch()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs font-semibold text-red-800 hover:bg-red-100 self-start sm:self-auto"
          >
            <RefreshCw size={14} /> Retry
          </button>
        </div>
      ) : sessions.length === 0 ? (
        <div className="rounded-xl border border-[#E5E7EB] bg-[#FFFFFF] p-8 text-center shadow-sm">
          <p className="text-sm font-semibold text-[#111827]">
            No activity sessions found
          </p>
          <p className="mt-1 text-xs text-[#6B7280]">
            Start a live session or log a completed workout from the catalogue above.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {sessions.map((session) => (
            <article
              key={session.id}
              data-session-id={session.id}
              className="rounded-xl border border-[#E5E7EB] bg-[#FFFFFF] p-4 shadow-sm transition hover:border-cyan-200"
            >
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-bold text-[#111827]">
                      {session.activityName}
                    </h3>
                    <span className="rounded-full bg-[#F1F5F9] px-2 py-0.5 text-[11px] font-medium text-[#475569]">
                      {ACTIVITY_TYPE_LABELS[session.activityType]}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                        session.status === "completed"
                          ? "bg-emerald-50 text-emerald-800"
                          : session.status === "abandoned"
                          ? "bg-slate-100 text-slate-700"
                          : "bg-cyan-50 text-cyan-800"
                      }`}
                    >
                      {SESSION_STATUS_LABELS[session.status]}
                    </span>
                    <span className="text-[11px] text-[#6B7280]">
                      {session.entryMode === "live" ? "Live" : "Manual"}
                    </span>
                  </div>

                  <p className="text-xs text-[#6B7280]">
                    {new Date(session.startedAt).toLocaleString()}
                  </p>

                  {/* Metrics summary chips — renders ONLY values returned in DTO */}
                  <div className="flex flex-wrap gap-3 pt-1 text-xs text-[#374151]">
                    {session.durationSeconds !== null && (
                      <span className="inline-flex items-center gap-1 font-medium">
                        <Clock size={13} className="text-cyan-600" />
                        {formatDurationHuman(session.durationSeconds)}
                      </span>
                    )}
                    {session.metrics?.distanceMeters !== undefined && (
                      <span>
                        Distance:{" "}
                        <strong>
                          {formatDistanceMeters(session.metrics.distanceMeters)}
                        </strong>
                      </span>
                    )}
                    {session.metrics?.steps !== undefined && (
                      <span className="inline-flex items-center gap-1">
                        <Footprints size={13} className="text-cyan-600" />
                        {session.metrics.steps.toLocaleString()} steps
                      </span>
                    )}
                    {session.derivedMetrics?.averagePaceSecondsPerKm !==
                      undefined && (
                      <span className="inline-flex items-center gap-1">
                        <Gauge size={13} className="text-cyan-600" />
                        {formatPaceSecondsPerKm(
                          session.derivedMetrics.averagePaceSecondsPerKm
                        )}
                      </span>
                    )}
                    {session.derivedMetrics?.averageSpeedMetersPerSecond !==
                      undefined && (
                      <span>
                        Speed:{" "}
                        <strong>
                          {formatSpeedMetersPerSecond(
                            session.derivedMetrics.averageSpeedMetersPerSecond
                          )}
                        </strong>
                      </span>
                    )}
                    {(session.derivedMetrics?.intervalCount ??
                      session.intervals?.length) !== undefined && (
                      <span>
                        Intervals:{" "}
                        <strong>
                          {session.derivedMetrics?.intervalCount ??
                            session.intervals?.length}
                        </strong>
                      </span>
                    )}
                    {(session.derivedMetrics?.roundCount ??
                      session.rounds?.length) !== undefined && (
                      <span>
                        Rounds:{" "}
                        <strong>
                          {session.derivedMetrics?.roundCount ??
                            session.rounds?.length}
                        </strong>
                      </span>
                    )}
                    {session.metrics?.perceivedExertion !== undefined && (
                      <span>
                        RPE: <strong>{session.metrics.perceivedExertion}/10</strong>
                      </span>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onSelectSession(session)}
                  className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3.5 py-2 text-xs font-semibold text-[#111827] hover:bg-[#F3F4F6] self-start sm:self-center shrink-0"
                >
                  <Eye size={14} /> Details
                </button>
              </div>
            </article>
          ))}

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-[#E5E7EB] bg-[#FFFFFF] px-4 py-3 text-xs">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="min-h-[44px] inline-flex items-center gap-1 rounded-xl border border-[#E5E7EB] px-3.5 py-2 font-semibold text-[#374151] hover:bg-[#F3F4F6] disabled:opacity-40"
              >
                <ChevronLeft size={14} /> Previous
              </button>
              <span className="font-medium text-[#4B5563]">
                Page {page} of {totalPages}
              </span>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="min-h-[44px] inline-flex items-center gap-1 rounded-xl border border-[#E5E7EB] px-3.5 py-2 font-semibold text-[#374151] hover:bg-[#F3F4F6] disabled:opacity-40"
              >
                Next <ChevronRight size={14} />
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
