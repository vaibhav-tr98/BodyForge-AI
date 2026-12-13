import { useQuery } from "@tanstack/react-query";
import { api } from "../services/api";
import { shouldRetryQuery } from "../lib/queryRetry";
import type { ApiResponse } from "../types";

export interface CoachingResponseDTO {
  summary: string;
  primaryAction: string;
  trainingGuidance: {
    status: "ready" | "light" | "rest";
    recommendation: string;
  };
  nutritionGuidance: {
    status: "on_track" | "needs_attention";
    recommendation: string;
  };
  progressInsight: {
    observation: string;
  };
}

export const useAICoaching = (date: string) => {
  return useQuery<CoachingResponseDTO, Error>({
    queryKey: ["ai-coaching", date],
    queryFn: async () => {
      const { data } = await api.get<ApiResponse<CoachingResponseDTO>>(
        `/api/analytics/coaching?date=${encodeURIComponent(date)}`,
        { timeout: 45000 }
      );
      if (!data.success || !data.data) {
        throw new Error(data.message || "Failed to fetch AI coaching");
      }
      return data.data;
    },
    staleTime: 4 * 60 * 60 * 1000, // 4 hours
    refetchOnWindowFocus: false,
    retry: shouldRetryQuery,
  });
};
