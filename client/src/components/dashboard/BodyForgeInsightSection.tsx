import React from "react";
import {
  Lightbulb,
  AlertCircle,
  Dumbbell,
  Utensils,
  CheckCircle,
  Activity,
} from "lucide-react";
import { useInsight } from "../../hooks/useInsight";

export const BodyForgeInsightSection: React.FC = () => {
  const today = new Date();
  const year = today.getFullYear();
  const month = String(today.getMonth() + 1).padStart(2, "0");
  const day = String(today.getDate()).padStart(2, "0");
  const todayDateStr = `${year}-${month}-${day}`;
  const { data: insight, isLoading, isError } = useInsight(todayDateStr);

  if (isLoading) {
    return (
      <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-2xl p-5 sm:p-6 shadow-sm animate-pulse flex items-center gap-4">
        <div className="w-10 h-10 bg-[#E5E7EB] rounded-xl shrink-0" />
        <div className="flex-1 min-w-0">
          <div className="h-5 bg-[#E5E7EB] rounded w-1/3 mb-2" />
          <div className="h-4 bg-[#F1F3F5] rounded w-2/3" />
        </div>
      </div>
    );
  }

  if (isError || !insight) {
    return (
      <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-2xl p-5 sm:p-6 shadow-sm flex items-start gap-4">
        <div className="bg-[#F1F3F5] p-3 rounded-xl text-[#6B7280] shrink-0">
          <AlertCircle className="w-6 h-6" />
        </div>
        <div className="min-w-0">
          <h2 className="text-base sm:text-lg font-bold text-[#111827] mb-1">
            BodyForge Insight
          </h2>
          <p className="text-[#6B7280] text-sm">Insight currently unavailable.</p>
        </div>
      </div>
    );
  }

  const getIcon = () => {
    switch (insight.type) {
      case "history_needed":
        return <Activity className="w-6 h-6 text-cyan-600" />;
      case "nutrition_config_needed":
      case "nutrition_gap":
        return <Utensils className="w-6 h-6 text-amber-600" />;
      case "on_track":
        return <CheckCircle className="w-6 h-6 text-emerald-600" />;
      case "no_workout":
        return <Dumbbell className="w-6 h-6 text-[#6B7280]" />;
      default:
        return <Lightbulb className="w-6 h-6 text-cyan-600" />;
    }
  };

  const getBorderColor = () => {
    if (insight.priority === "high") return "border-amber-200";
    if (insight.priority === "medium") return "border-cyan-200";
    return "border-[#E5E7EB]";
  };

  return (
    <div
      className={`bg-[#FFFFFF] border ${getBorderColor()} rounded-2xl p-5 sm:p-6 shadow-sm transition-all duration-300 relative overflow-hidden group`}
    >
      <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4 relative z-10">
        <div className="bg-[#F7F8FA] p-3 rounded-xl border border-[#E5E7EB] shrink-0">
          {getIcon()}
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1">
            <h2 className="text-base sm:text-lg font-bold text-[#111827]">
              {insight.title}
            </h2>
          </div>
          <p className="text-[#4B5563] text-sm sm:text-base leading-relaxed mb-3">
            {insight.message}
          </p>

          <div className="flex flex-wrap gap-2 mt-2">
            {insight.context.workoutName && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#F7F8FA] border border-[#E5E7EB] text-xs font-medium text-[#374151]">
                <Dumbbell className="w-3 h-3 text-cyan-600" />
                {insight.context.workoutName}
              </span>
            )}

            {insight.context.proteinPercent !== undefined &&
              insight.context.proteinPercent > 0 && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#F7F8FA] border border-[#E5E7EB] text-xs font-medium text-[#374151]">
                  <Utensils className="w-3 h-3 text-cyan-600" />
                  Protein: {insight.context.proteinPercent}%
                </span>
              )}

            {insight.context.readinessScore !== undefined &&
              insight.context.readinessScore > 0 && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#F7F8FA] border border-[#E5E7EB] text-xs font-medium text-[#374151]">
                  <Activity className="w-3 h-3 text-cyan-600" />
                  Readiness: {insight.context.readinessScore}
                </span>
              )}
          </div>
        </div>
      </div>
    </div>
  );
};
