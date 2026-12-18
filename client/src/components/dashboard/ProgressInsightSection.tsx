import React from "react";
import { useProgressInsight } from "../../hooks/useProgressInsight";
import {
  TrendingUp,
  TrendingDown,
  Minus,
  Info,
  Flame,
  Activity,
  Ruler,
} from "lucide-react";
import type { ProgressInsightPriority } from "../../types/progressInsight.types";
import { getLocalDateString } from "../../utils/date";

export const ProgressInsightSection: React.FC = () => {
  const today = getLocalDateString();
  const { data: insight, isLoading, isError } = useProgressInsight(today);

  if (isLoading) {
    return (
      <div className="bg-[#FFFFFF] rounded-2xl p-5 sm:p-6 border border-[#E5E7EB] shadow-sm animate-pulse">
        <div className="h-5 bg-[#E5E7EB] rounded w-1/3 mb-4" />
        <div className="h-4 bg-[#F1F3F5] rounded w-2/3 mb-2" />
        <div className="h-4 bg-[#F1F3F5] rounded w-1/2" />
      </div>
    );
  }

  if (isError || !insight) {
    return null;
  }

  const getPriorityColor = (priority: ProgressInsightPriority) => {
    switch (priority) {
      case "high":
        return "text-cyan-700";
      case "medium":
        return "text-blue-700";
      case "low":
      default:
        return "text-[#111827]";
    }
  };

  const getPriorityBorder = (priority: ProgressInsightPriority) => {
    switch (priority) {
      case "high":
        return "border-cyan-200 bg-cyan-50/40";
      case "medium":
        return "border-blue-200 bg-blue-50/40";
      case "low":
      default:
        return "border-[#E5E7EB] bg-[#FFFFFF]";
    }
  };

  const getIcon = () => {
    switch (insight.type) {
      case "no_history":
      case "insufficient_history":
        return <Info className="w-6 h-6 text-cyan-600" />;
      case "body_fat_improvement":
      case "measurement_improvement":
      case "weight_loss":
        return <TrendingDown className="w-6 h-6 text-emerald-600" />;
      case "weight_gain":
      case "body_fat_increase":
        return <TrendingUp className="w-6 h-6 text-amber-600" />;
      case "weight_stable":
        return <Minus className="w-6 h-6 text-[#6B7280]" />;
      default:
        return <Activity className="w-6 h-6 text-cyan-600" />;
    }
  };

  const renderContextMetric = (
    label: string,
    previous: number | null,
    current: number | null,
    unit: string,
    Icon: React.ElementType
  ) => {
    if (previous === null || current === null) return null;

    return (
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 bg-[#FFFFFF] p-3 rounded-xl border border-[#E5E7EB] shadow-2xs">
        <Icon className="w-4 h-4 text-[#6B7280] shrink-0" />
        <span className="text-[#6B7280] text-sm font-medium">{label}:</span>
        <div className="flex items-center font-semibold text-sm">
          <span className="text-[#4B5563]">
            {previous} {unit}
          </span>
          <span className="mx-1.5 text-[#9CA3AF]">→</span>
          <span className="text-[#111827] font-bold">
            {current} {unit}
          </span>
        </div>
      </div>
    );
  };

  return (
    <div
      className={`rounded-2xl p-5 sm:p-6 border ${getPriorityBorder(insight.priority)} shadow-sm transition-colors duration-300`}
    >
      <div className="flex items-start gap-4">
        <div className="p-2.5 bg-[#FFFFFF] rounded-xl border border-[#E5E7EB] shrink-0">
          {getIcon()}
        </div>

        <div className="flex-1 min-w-0">
          <h3 className={`text-base sm:text-lg font-bold mb-1 ${getPriorityColor(insight.priority)}`}>
            {insight.title}
          </h3>
          <p className="text-[#4B5563] text-sm mb-4 leading-relaxed">
            {insight.message}
          </p>

          {(insight.context.previousWeight !== null ||
            insight.context.previousBodyFat !== null ||
            insight.context.previousWaist !== null) && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-4">
              {renderContextMetric(
                "Weight",
                insight.context.previousWeight,
                insight.context.currentWeight,
                "kg",
                Activity
              )}
              {renderContextMetric(
                "Body Fat",
                insight.context.previousBodyFat,
                insight.context.currentBodyFat,
                "%",
                Flame
              )}
              {renderContextMetric(
                "Waist",
                insight.context.previousWaist,
                insight.context.currentWaist,
                "cm",
                Ruler
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
