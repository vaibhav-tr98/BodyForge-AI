import type { QueryClient } from "@tanstack/react-query";
import type { NutritionOverview } from "../types";

export interface NutritionCacheClient {
  invalidateQueries: QueryClient["invalidateQueries"];
  setQueriesData?: QueryClient["setQueriesData"];
}

/**
 * Synchronizes React Query caches immediately after creating, updating, or deleting a nutrition entry.
 * If any matching day was previously confirmed complete, its cached tracking state is immediately
 * downgraded to `partial` before background refetches settle.
 */
export function syncNutritionCachesAfterEntryMutation(
  queryClient: NutritionCacheClient,
  affectedDates?: string[]
): void {
  const dateFilter =
    affectedDates && affectedDates.length > 0 ? new Set(affectedDates) : null;

  if (typeof queryClient.setQueriesData === "function") {
    queryClient.setQueriesData<NutritionOverview>(
      { queryKey: ["nutrition", "today-overview"] },
      (prev) => {
        if (!prev || prev.trackingStatus !== "complete") {
          return prev;
        }
        if (dateFilter && !dateFilter.has(prev.date)) {
          return prev;
        }
        return {
          ...prev,
          trackingStatus: "partial",
          isDayComplete: false,
        };
      }
    );
  }

  queryClient.invalidateQueries({ queryKey: ["nutrition"] });
  queryClient.invalidateQueries({ queryKey: ["dailySummary"] });
  queryClient.invalidateQueries({ queryKey: ["nutrition-analysis"] });
  queryClient.invalidateQueries({ queryKey: ["ai-coaching"] });
  queryClient.invalidateQueries({ queryKey: ["insight"] });
}
