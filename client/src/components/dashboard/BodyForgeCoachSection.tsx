import React from 'react';
import { Link } from 'react-router-dom';
import { useAICoaching } from '../../hooks/useAICoaching';
import { Sparkles, Target, ArrowRight } from 'lucide-react';
import { getLocalDateString } from '../../utils/date';

interface BodyForgeCoachSectionProps {
  date?: Date;
}

export const BodyForgeCoachSection: React.FC<BodyForgeCoachSectionProps> = ({ date = new Date() }) => {
  const dateString = getLocalDateString(date);
  const { data, isLoading, isError } = useAICoaching(dateString);

  if (isLoading) {
    return (
      <section>
        <h2 className="text-sm font-bold tracking-wider text-[#6B7280] uppercase mb-3">
          BodyForge Coach
        </h2>
        <div className="rounded-xl border border-[#E5E7EB] bg-[#FFFFFF] p-5 shadow-sm animate-pulse min-h-[120px]">
          <div className="h-4 w-32 bg-[#E5E7EB] rounded mb-3"></div>
          <div className="h-12 w-full bg-[#E5E7EB] rounded"></div>
        </div>
      </section>
    );
  }

  if (isError || !data) {
    // Deterministic fallback / unavailable
    return (
      <section>
        <h2 className="text-sm font-bold tracking-wider text-[#6B7280] uppercase mb-3 flex items-center gap-2">
          <Sparkles size={14} className="text-cyan-500" />
          BodyForge Coach
        </h2>
        <div className="rounded-xl border border-[#E5E7EB] bg-[#FFFFFF] p-5 shadow-sm text-center">
          <p className="text-sm font-medium text-[#6B7280] mb-3">
            Coach is resting. Keep training to generate insights!
          </p>
          <Link
            to="/coach"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-cyan-600 hover:text-cyan-700 transition"
          >
            <span>Ask AI Coach</span>
            <ArrowRight size={14} />
          </Link>
        </div>
      </section>
    );
  }

  return (
    <section className="min-w-0" data-testid="coach-section">
      <h2 className="text-sm font-bold tracking-wider text-[#6B7280] uppercase mb-3 flex items-center gap-2 min-w-0">
        <Sparkles size={14} className="text-cyan-600 shrink-0" />
        <span>BodyForge Coach</span>
      </h2>
      <div
        data-testid="coach-card"
        className="rounded-xl border border-[#E5E7EB] bg-[#FFFFFF] p-4 shadow-sm min-w-0"
      >
        <p
          data-testid="coach-summary"
          className="text-sm font-medium text-[#111827] leading-relaxed mb-3 break-words [overflow-wrap:anywhere]"
        >
          "{data.summary}"
        </p>
        
        <div className="flex items-start gap-2 bg-[#F1F3F5] rounded-lg p-3 min-w-0">
          <Target className="w-4 h-4 text-cyan-600 flex-shrink-0 mt-0.5" />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-[#111827] uppercase tracking-wider mb-0.5">Priority</p>
            <p
              data-testid="coach-primary-action"
              className="text-xs text-[#6B7280] leading-relaxed break-words [overflow-wrap:anywhere]"
            >
              {data.primaryAction}
            </p>
          </div>
        </div>

        <div className="mt-3 pt-3 border-t border-[#E5E7EB] flex flex-wrap items-center justify-between gap-2 min-w-0">
          <span className="text-xs font-medium text-[#6B7280]">Want in-depth advice?</span>
          <Link
            to="/coach"
            className="inline-flex items-center gap-1 min-h-[36px] text-xs font-semibold text-cyan-600 hover:text-cyan-700 transition shrink-0"
          >
            Chat with Coach
            <ArrowRight size={14} />
          </Link>
        </div>
      </div>
    </section>
  );
};
