import React, { useEffect, useState } from "react";
import {
  AlertCircle,
  CalendarPlus,
  Flame,
  HeartPulse,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import { useActivityCatalog } from "../../hooks/useActivities";
import { getErrorMessage } from "../../services/api";
import {
  ACTIVITY_TYPE_LABELS,
  type ActivityDefinition,
  CATALOG_ACTIVITY_TYPES,
  type CatalogActivityType,
  METRIC_CAPABILITY_LABELS,
  TRACKING_PROFILES,
  TRACKING_PROFILE_LABELS,
  type TrackingProfile,
  groupActivitiesByType,
} from "../../types/activity";

interface ActivityCatalogSectionProps {
  onStartActivity: (activity: ActivityDefinition) => void;
  onLogManualActivity: (activity: ActivityDefinition) => void;
  startingActivitySlug?: string | null;
}

const GROUP_ICONS: Record<CatalogActivityType, React.ReactNode> = {
  cardio: <HeartPulse size={16} className="text-cyan-600" />,
  mobility: <Sparkles size={16} className="text-emerald-600" />,
  conditioning: <Flame size={16} className="text-amber-600" />,
};

export function ActivityCatalogSection({
  onStartActivity,
  onLogManualActivity,
  startingActivitySlug = null,
}: ActivityCatalogSectionProps) {
  const [searchInput, setSearchInput] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [selectedType, setSelectedType] = useState<CatalogActivityType | "">("");
  const [selectedProfile, setSelectedProfile] = useState<TrackingProfile | "">("");

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const { data, isLoading, isError, error, refetch } = useActivityCatalog({
    activityType: selectedType,
    trackingProfile: selectedProfile,
    q: debouncedQuery,
    page: 1,
    limit: 50,
  });

  const activities = data?.activities ?? [];
  const grouped = groupActivitiesByType(activities);

  const handleResetFilters = () => {
    setSearchInput("");
    setDebouncedQuery("");
    setSelectedType("");
    setSelectedProfile("");
  };

  return (
    <section
      aria-labelledby="activity-catalogue-heading"
      className="space-y-4"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2
            id="activity-catalogue-heading"
            className="text-lg font-bold text-[#111827]"
          >
            Activity Catalogue
          </h2>
          <p className="text-xs text-[#6B7280] mt-0.5">
            Start a live timer session or log past cardio, mobility, and conditioning sessions.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <div className="relative w-full sm:w-64">
            <Search
              size={16}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#6B7280]"
            />
            <input
              type="search"
              aria-label="Search activities"
              placeholder="Search activities..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              className="w-full min-h-[44px] rounded-xl border border-[#E5E7EB] bg-[#FFFFFF] py-2 pl-9 pr-9 text-base sm:text-sm text-[#111827] placeholder-[#6B7280] focus:border-cyan-500 focus:outline-none focus:ring-2 focus:ring-cyan-500"
            />
            {searchInput && (
              <button
                type="button"
                aria-label="Clear activity search"
                onClick={() => {
                  setSearchInput("");
                  setDebouncedQuery("");
                }}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg p-1 text-[#6B7280] hover:text-[#111827]"
              >
                <X size={14} />
              </button>
            )}
          </div>

          <select
            aria-label="Filter by tracking profile"
            value={selectedProfile}
            onChange={(e) =>
              setSelectedProfile(e.target.value as TrackingProfile | "")
            }
            className="w-full sm:w-auto min-h-[44px] rounded-xl border border-[#E5E7EB] bg-[#FFFFFF] px-3 py-2 text-sm text-[#111827] focus:border-cyan-500 focus:outline-none focus:ring-2 focus:ring-cyan-500"
          >
            <option value="">All Profiles</option>
            {TRACKING_PROFILES.map((profile) => (
              <option key={profile} value={profile}>
                {TRACKING_PROFILE_LABELS[profile]}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Activity Type Filter Pills */}
      <div
        className="flex flex-wrap gap-2"
        role="group"
        aria-label="Filter catalogue by activity type"
      >
        <button
          type="button"
          data-filter-type="all"
          aria-pressed={selectedType === ""}
          onClick={() => setSelectedType("")}
          className={`min-h-[44px] rounded-full border px-4 py-2 text-xs font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-600 ${
            selectedType === ""
              ? "border-cyan-600 bg-cyan-600 text-white"
              : "border-[#E5E7EB] bg-[#FFFFFF] text-[#374151] hover:bg-[#F3F4F6]"
          }`}
        >
          All
        </button>
        {CATALOG_ACTIVITY_TYPES.map((type) => {
          const active = selectedType === type;
          return (
            <button
              key={type}
              type="button"
              data-filter-type={type}
              aria-pressed={active}
              onClick={() => setSelectedType(type)}
              className={`min-h-[44px] rounded-full border px-4 py-2 text-xs font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-600 ${
                active
                  ? "border-cyan-600 bg-cyan-600 text-white"
                  : "border-[#E5E7EB] bg-[#FFFFFF] text-[#374151] hover:bg-[#F3F4F6]"
              }`}
            >
              {ACTIVITY_TYPE_LABELS[type]}
            </button>
          );
        })}
      </div>

      {/* Loading / Error / Empty / Grouped Catalogue */}
      {isLoading ? (
        <div
          className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
          aria-label="Loading activities"
        >
          {Array.from({ length: 6 }, (_, i) => (
            <div
              key={i}
              className="rounded-xl border border-[#E5E7EB] bg-[#FFFFFF] p-4 shadow-sm animate-pulse space-y-3"
            >
              <div className="h-5 w-36 rounded bg-[#E5E7EB]" />
              <div className="h-10 w-full rounded bg-[#F3F4F6]" />
              <div className="flex gap-2">
                <div className="h-5 w-16 rounded-full bg-[#E5E7EB]" />
                <div className="h-5 w-16 rounded-full bg-[#E5E7EB]" />
              </div>
              <div className="h-9 w-full rounded-lg bg-[#E5E7EB]" />
            </div>
          ))}
        </div>
      ) : isError ? (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-900 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle size={18} className="mt-0.5 shrink-0 text-red-600" />
            <div>
              <p className="font-semibold">Unable to load activity catalogue</p>
              <p className="text-xs text-red-700 mt-0.5">
                {getErrorMessage(error)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => refetch()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-white px-3 py-2 text-xs font-semibold text-red-800 hover:bg-red-100 self-start sm:self-auto"
          >
            <RefreshCw size={14} /> Retry
          </button>
        </div>
      ) : grouped.length === 0 ? (
        <div className="rounded-xl border border-[#E5E7EB] bg-[#FFFFFF] p-8 text-center shadow-sm">
          <p className="text-sm font-semibold text-[#111827]">
            No activities matched your current filters
          </p>
          <p className="mt-1 text-xs text-[#6B7280]">
            Try clearing the search query or switching activity filters.
          </p>
          {(searchInput || selectedType || selectedProfile) && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="mt-4 inline-flex items-center rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] px-3.5 py-2 text-xs font-semibold text-[#111827] hover:bg-[#F3F4F6]"
            >
              Reset Filters
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-6">
          {grouped.map((group) => (
            <div key={group.activityType} className="space-y-3">
              <div className="flex items-center gap-2">
                {GROUP_ICONS[group.activityType]}
                <h3 className="text-sm font-bold uppercase tracking-wider text-[#374151]">
                  {group.label}
                </h3>
                <span className="rounded-full bg-[#E5E7EB] px-2 py-0.5 text-[11px] font-semibold text-[#374151]">
                  {group.items.length}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {group.items.map((activity) => {
                  const isStarting = startingActivitySlug === activity.slug;
                  return (
                    <article
                      key={activity.slug}
                      data-activity-slug={activity.slug}
                      className="flex flex-col justify-between rounded-xl border border-[#E5E7EB] bg-[#FFFFFF] p-4 shadow-sm transition hover:border-cyan-200 min-w-0"
                    >
                      <div className="space-y-2.5 min-w-0">
                        <div className="flex flex-wrap items-start justify-between gap-2 min-w-0">
                          <h4 className="text-base font-bold text-[#111827] min-w-0 break-words">
                            {activity.name}
                          </h4>
                          <span className="rounded-full bg-[#F1F5F9] px-2 py-0.5 text-[11px] font-medium text-[#475569] max-w-full break-words">
                            {TRACKING_PROFILE_LABELS[activity.trackingProfile]}
                          </span>
                        </div>

                        <p className="text-xs leading-relaxed text-[#4B5563] break-words">
                          {activity.description}
                        </p>

                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {activity.supportedMetrics.map((metric) => (
                            <span
                              key={metric}
                              className="rounded-md bg-cyan-50 px-2 py-0.5 text-[11px] font-medium text-cyan-800"
                            >
                              {METRIC_CAPABILITY_LABELS[metric]}
                            </span>
                          ))}
                        </div>
                      </div>

                      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[#F3F4F6] pt-3">
                        <button
                          type="button"
                          disabled={startingActivitySlug !== null}
                          onClick={() => onStartActivity(activity)}
                          aria-label={`Start ${activity.name}`}
                          className="flex-1 min-w-0 min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-cyan-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-cyan-700 disabled:opacity-50"
                        >
                          <Play size={14} className="fill-current shrink-0" />
                          <span>{isStarting ? "Starting..." : "Start"}</span>
                        </button>
                        <button
                          type="button"
                          disabled={startingActivitySlug !== null}
                          onClick={() => onLogManualActivity(activity)}
                          aria-label={`Log ${activity.name} manually`}
                          className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#E5E7EB] bg-[#FFFFFF] px-3.5 py-2 text-xs font-semibold text-[#374151] transition hover:bg-[#F3F4F6] disabled:opacity-50"
                        >
                          <CalendarPlus size={14} className="shrink-0" />
                          <span>Log</span>
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
