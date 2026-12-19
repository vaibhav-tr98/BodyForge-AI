import { INCOMPLETE_NUTRITION_NOTICE, NutritionAnalysisContext, NutritionAnalysisDTO } from "../types/nutritionAnalysis.types";
import type { NutritionTrackingStatus } from "../models/NutritionDayStatus";
import { AIProvider } from "./aiProvider.service";
import { normalizeGeminiError } from "../utils/geminiError";
import { AppError } from "../errors/AppError";
import { nutritionService } from "./nutrition.service";
import { nutritionTargetService } from "./nutritionTarget.service";
import { workoutRecommendationService } from "./workoutRecommendation.service";
import { userRepository } from "../repositories/user.repository";
import { aiAnalysisCacheRepository } from "../repositories/aiAnalysisCache.repository";
import { hashContext } from "../utils/hashContext";
import { env } from "../config/env";
import logger from "../utils/logger";

const CACHE_TTL_MS = 4 * 60 * 60 * 1000; // 4 hours

export class NutritionAnalysisService {
  public async getNutritionAnalysis(
    userId: string,
    date: string,
    abortSignal?: AbortSignal
  ): Promise<NutritionAnalysisDTO> {
    const user = await userRepository.findById(userId);
    if (!user) {
      throw new AppError("User not found", 404);
    }

    const summary = await nutritionService.getSummary(userId, date);

    // Check if any nutrition entries exist for this day
    if (
      summary.totalCalories === 0 &&
      summary.totalProtein === 0 &&
      summary.totalCarbs === 0 &&
      summary.totalFat === 0
    ) {
      return {
        summary: "No nutrition logged for today.",
        positives: [],
        attention: [],
        nextAction: "Log your meals to receive AI nutrition analysis.",
      };
    }

    const targets = nutritionTargetService.calculateTargets(user as any);

    let caloriePercentage = null;
    let proteinPercentage = null;
    let nutritionStatus: string | null = null;

    if (targets && targets.calories > 0) {
      caloriePercentage = Math.round((summary.totalCalories / targets.calories) * 100);
      proteinPercentage =
        targets.protein > 0
          ? Math.round((summary.totalProtein / targets.protein) * 100)
          : null;

      if (summary.totalCalories >= targets.calories) {
        nutritionStatus = "target_reached";
      } else if (summary.totalCalories >= targets.calories * 0.85) {
        nutritionStatus = "on_track";
      } else {
        nutritionStatus = "below_target";
      }
    }

    const workoutRec = await workoutRecommendationService.getTodayRecommendation(userId, date);
    const hasExplicitTrackingStatus = summary.trackingStatus !== undefined;
    const trackingStatus: NutritionTrackingStatus = summary.trackingStatus ?? "unknown";
    const isDayComplete = trackingStatus === "complete";

    const context: NutritionAnalysisContext = {
      date,
      caloriesConsumed: summary.totalCalories,
      calorieTarget: targets?.calories ?? null,
      caloriePercentage,
      proteinConsumed: summary.totalProtein,
      proteinTarget: targets?.protein ?? null,
      proteinPercentage,
      carbsConsumed: summary.totalCarbs,
      fatConsumed: summary.totalFat,
      fitnessGoal: user.fitnessGoal ?? null,
      nutritionStatus,
      trackingStatus,
      isDayComplete,
      loggedEntryCount: typeof summary.entryCount === "number" ? summary.entryCount : null,
      valuesAreEstimates: true,
      targetsAreEstimates: targets !== null,
      workoutRecommendationName: workoutRec.recommendation?.workoutName ?? null,
    };

    // --- Cache check ---
    const inputHash = hashContext(context);
    const cached = await aiAnalysisCacheRepository.findValid({
      userId,
      date,
      type: "nutrition",
      inputHash,
    });
    if (cached) {
      logger.info("Returning cached nutrition analysis", { userId, date });
      return cached.result as NutritionAnalysisDTO;
    }

    // --- Gemini call ---
    try {
      const rawResponse = abortSignal
        ? await AIProvider.generateNutritionAnalysis(userId, context, { abortSignal })
        : await AIProvider.generateNutritionAnalysis(userId, context);

      const aiResponse: NutritionAnalysisDTO =
        hasExplicitTrackingStatus && !isDayComplete && !rawResponse.summary.includes(INCOMPLETE_NUTRITION_NOTICE)
          ? {
              ...rawResponse,
              summary: `${INCOMPLETE_NUTRITION_NOTICE}${rawResponse.summary ? ` ${rawResponse.summary}` : ""}`,
            }
          : rawResponse;

      // Save to cache only on success
      await aiAnalysisCacheRepository.save({
        userId,
        date,
        type: "nutrition",
        inputHash,
        result: aiResponse,
        model: env.aiModel,
        expiresAt: new Date(Date.now() + CACHE_TTL_MS),
      });

      return aiResponse;
    } catch (error) {
      logger.error("AI Nutrition Analysis failed", { userId, date, error });
      throw normalizeGeminiError(error, "AI analysis is temporarily unavailable.");
    }
  }
}

export const nutritionAnalysisService = new NutritionAnalysisService();
