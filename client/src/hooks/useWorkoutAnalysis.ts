import { useQuery } from "@tanstack/react-query";
import { analyticsService } from "../services/analytics.service";
import { shouldRetryQuery } from "../lib/queryRetry";
import type { WorkoutAnalysisDTO } from "../types/workoutAnalysis.types";

export const useWorkoutAnalysis = (date: string) => {
  return useQuery<WorkoutAnalysisDTO, Error>({
    queryKey: ["workout-analysis", date],
    queryFn: () => analyticsService.getWorkoutAnalysis(date),
    staleTime: 15 * 60 * 1000, // 15 minutes
    retry: shouldRetryQuery,
    refetchOnWindowFocus: false,
  });
};
