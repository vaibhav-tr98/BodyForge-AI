import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  mountNutritionSyncListeners,
  setOnNutritionSyncedCallback,
} from "../../lib/nutritionOutbox";
import { syncNutritionCachesAfterEntryMutation } from "../../utils/nutritionCache";

export default function NutritionSyncBridge() {
  const queryClient = useQueryClient();

  useEffect(() => {
    setOnNutritionSyncedCallback((dates) => {
      syncNutritionCachesAfterEntryMutation(queryClient, dates);
    });
    const cleanup = mountNutritionSyncListeners();
    return () => {
      cleanup();
      setOnNutritionSyncedCallback(null);
    };
  }, [queryClient]);

  return null;
}
