import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Activity, TrendingDown, TrendingUp, Minus } from "lucide-react";
import { getProgressSummary } from "../../services/progress.service";

export default function ProgressSnapshotSection() {
  const { data: summary, isLoading, isError } = useQuery({
    queryKey: ["progress", "summary"],
    queryFn: getProgressSummary,
  });

  if (isLoading) {
    return (
      <div className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-5 sm:p-6 shadow-sm animate-pulse">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-[#111827] flex items-center gap-2">
            <Activity className="h-5 w-5 text-cyan-600" />
            Progress
          </h2>
        </div>
        <div className="mt-5 grid grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <div key={i}>
              <div className="h-3 w-16 bg-[#E5E7EB] rounded mb-2" />
              <div className="h-7 w-20 bg-[#F1F3F5] rounded" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (isError) {
    return (
      <div className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-5 sm:p-6 shadow-sm">
        <h2 className="text-lg font-bold text-[#111827]">Progress Snapshot</h2>
        <div className="mt-3 text-sm text-red-600">Failed to load progress data.</div>
      </div>
    );
  }

  const hasHistory = summary && summary.totalEntries > 0;

  return (
    <div className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-5 sm:p-6 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-bold text-[#111827] flex items-center gap-2">
          <Activity className="h-5 w-5 text-cyan-600" />
          Progress
        </h2>
        {hasHistory && (
          <Link
            to="/progress"
            className="text-sm font-semibold text-cyan-700 hover:text-cyan-800"
          >
            View Details
          </Link>
        )}
      </div>

      <div className="mt-5 @container">
        {hasHistory ? (
          <div className="grid grid-cols-1 @[20rem]:grid-cols-3 gap-4">
            <div>
              <p className="text-xs font-bold text-[#6B7280] uppercase tracking-wider">
                Current
              </p>
              <p className="mt-1 text-2xl font-bold text-[#111827]">
                {summary.currentWeight}{" "}
                <span className="text-sm font-medium text-[#6B7280]">kg</span>
              </p>
            </div>
            <div>
              <p className="text-xs font-bold text-[#6B7280] uppercase tracking-wider">
                Change
              </p>
              <p className="mt-1 text-2xl font-bold text-[#111827]">
                {summary.weightChange! > 0 ? "+" : ""}
                {summary.weightChange}{" "}
                <span className="text-sm font-medium text-[#6B7280]">kg</span>
              </p>
            </div>
            <div>
              <p className="text-xs font-bold text-[#6B7280] uppercase tracking-wider">
                Trend
              </p>
              <div className="mt-1 flex items-center gap-1.5">
                {summary.trend === "losing" ? (
                  <TrendingDown className="h-5 w-5 text-emerald-600" />
                ) : summary.trend === "gaining" ? (
                  <TrendingUp className="h-5 w-5 text-rose-600" />
                ) : (
                  <Minus className="h-5 w-5 text-[#6B7280]" />
                )}
                <span className="text-lg font-bold text-[#111827] capitalize">
                  {summary.trend}
                </span>
              </div>
            </div>
          </div>
        ) : (
          <div className="text-center py-4">
            <p className="text-sm text-[#6B7280] mb-4">No progress history yet.</p>
            <Link
              to="/progress"
              className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-cyan-600 px-4 py-2 text-sm font-semibold text-white hover:bg-cyan-700 transition-colors"
            >
              Track Progress
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
