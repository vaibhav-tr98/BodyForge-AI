import { aiCoachingService } from "../aiCoaching.service";
import { AIProvider } from "../aiProvider.service";
import { buildNutritionAnalysisPrompt } from "../prompts/nutritionAnalysis.prompt";
import { buildAICoachingPrompt } from "../prompts/aiCoaching.prompt";
import { buildCoachingCopilotPrompt } from "../prompts/coachingCopilot.prompt";
import { aiAnalysisCacheRepository } from "../../repositories/aiAnalysisCache.repository";
import { userRepository } from "../../repositories/user.repository";
import { workoutSessionRepository } from "../../repositories/workoutSession.repository";
import { analyticsService } from "../analytics.service";
import { nutritionService } from "../nutrition.service";
import { nutritionTargetService } from "../nutritionTarget.service";
import { progressService } from "../progress.service";
import { INCOMPLETE_NUTRITION_NOTICE } from "../../types/nutritionAnalysis.types";

jest.mock("../aiProvider.service");
jest.mock("../../repositories/aiAnalysisCache.repository");
jest.mock("../../repositories/user.repository");
jest.mock("../../repositories/workoutSession.repository");
jest.mock("../analytics.service");
jest.mock("../nutrition.service");
jest.mock("../nutritionTarget.service");
jest.mock("../progress.service");

describe("Nutrition Trust & AI Coach Response Structure", () => {
  const userId = "user-trust-1";
  const date = "2026-12-19";

  beforeEach(() => {
    jest.clearAllMocks();
    (userRepository.findById as jest.Mock).mockResolvedValue({
      _id: userId,
      fitnessGoal: "build_muscle",
      experienceLevel: "intermediate",
      gender: "male",
    });
    (analyticsService.getTrainingReadiness as jest.Mock).mockResolvedValue(null);
    (workoutSessionRepository.getRecentCompletedSessions as jest.Mock).mockResolvedValue([]);
    (workoutSessionRepository.findActiveSession as jest.Mock).mockResolvedValue(null);
    (progressService.getProgressHistory as jest.Mock).mockResolvedValue([]);
    (nutritionTargetService.calculateTargets as jest.Mock).mockReturnValue({
      calories: 2500,
      protein: 170,
    });
    (aiAnalysisCacheRepository.findValid as jest.Mock).mockResolvedValue(null);
    (aiAnalysisCacheRepository.save as jest.Mock).mockResolvedValue({});
  });

  it("includes incomplete intake guardrail and target estimate instructions in prompts across states", () => {
    const partialPrompt = buildNutritionAnalysisPrompt({
      date,
      caloriesConsumed: 358,
      calorieTarget: 2500,
      caloriePercentage: 14,
      proteinConsumed: 28,
      proteinTarget: 170,
      proteinPercentage: 16,
      carbsConsumed: 30,
      fatConsumed: 10,
      fitnessGoal: "build_muscle",
      nutritionStatus: "below_target",
      trackingStatus: "partial",
      isDayComplete: false,
      loggedEntryCount: 1,
      valuesAreEstimates: true,
      targetsAreEstimates: true,
      workoutRecommendationName: null,
    });

    expect(partialPrompt.systemInstruction).toContain(INCOMPLETE_NUTRITION_NOTICE);
    expect(partialPrompt.systemInstruction).toContain("NEVER diagnose severe under-eating");
    expect(partialPrompt.systemInstruction).toContain("estimates");

    const unknownCoachPrompt = buildAICoachingPrompt({
      date,
      userProfile: { fitnessGoal: "build_muscle", experienceLevel: "intermediate", gender: "male" },
      readiness: null,
      recentWorkouts: [],
      nutrition: {
        caloriesConsumed: 358,
        calorieTarget: 2500,
        proteinConsumed: 28,
        proteinTarget: 170,
        status: "below_target",
        trackingStatus: "unknown",
        isDayComplete: false,
        targetsAreEstimates: true,
      },
      progress: null,
      activeWorkoutId: null,
    });
    expect(unknownCoachPrompt.systemInstruction).toContain(INCOMPLETE_NUTRITION_NOTICE);
    expect(unknownCoachPrompt.userPrompt).toContain("Tracking Completeness: unknown");

    const completePrompt = buildNutritionAnalysisPrompt({
      date,
      caloriesConsumed: 2450,
      calorieTarget: 2500,
      caloriePercentage: 98,
      proteinConsumed: 168,
      proteinTarget: 170,
      proteinPercentage: 99,
      carbsConsumed: 260,
      fatConsumed: 70,
      fitnessGoal: "build_muscle",
      nutritionStatus: "on_track",
      trackingStatus: "complete",
      isDayComplete: true,
      loggedEntryCount: 4,
      valuesAreEstimates: true,
      targetsAreEstimates: true,
      workoutRecommendationName: null,
    });
    expect(completePrompt.systemInstruction).toContain('confirmed "complete"');
    expect(completePrompt.systemInstruction).toContain("remain estimates");
  });

  it("enforces conversational mobile-friendly structure and completeness rules in Copilot Coach prompt", () => {
    const prompt = buildCoachingCopilotPrompt("### VERIFIED DATA\n- Sample");
    expect(prompt).toContain("2-3 concise sentences");
    expect(prompt).toContain("3-4 practical, prioritized action steps");
    expect(prompt).toContain("explicitly requests a detailed or comprehensive breakdown");
    expect(prompt).toContain(INCOMPLETE_NUTRITION_NOTICE);
  });

  it("prepends incomplete nutrition notice in AICoachingService for partial/unknown days but not complete days", async () => {
    (nutritionService.getSummary as jest.Mock).mockResolvedValueOnce({
      date,
      totalCalories: 358,
      totalProtein: 24,
      totalCarbs: 35,
      totalFat: 10,
      entryCount: 1,
      trackingStatus: "partial",
      isDayComplete: false,
    });
    (AIProvider.generateCoaching as jest.Mock).mockResolvedValueOnce({
      summary: "Focus on logging your meals and evening session.",
      primaryAction: "Finish logging meals",
      trainingGuidance: { status: "ready", recommendation: "Train upper body" },
      nutritionGuidance: { status: "needs_attention", recommendation: "You have logged 24g protein so far." },
      progressInsight: { observation: "Keep tracking weekly weights." },
    });

    const partialBrief = await aiCoachingService.getCoaching(userId, date);
    expect(partialBrief.nutritionGuidance.recommendation).toContain(INCOMPLETE_NUTRITION_NOTICE);
    expect(partialBrief.nutritionGuidance.recommendation).toContain("You have logged 24g protein so far.");

    (nutritionService.getSummary as jest.Mock).mockResolvedValueOnce({
      date,
      totalCalories: 2480,
      totalProtein: 170,
      totalCarbs: 280,
      totalFat: 70,
      entryCount: 4,
      trackingStatus: "complete",
      isDayComplete: true,
    });
    (AIProvider.generateCoaching as jest.Mock).mockResolvedValueOnce({
      summary: "Great full-day alignment.",
      primaryAction: "Recover tonight",
      trainingGuidance: { status: "ready", recommendation: "Good to train" },
      nutritionGuidance: { status: "on_track", recommendation: "Estimated totals are close to target." },
      progressInsight: { observation: "Consistent week." },
    });

    const completeBrief = await aiCoachingService.getCoaching(userId, date);
    expect(completeBrief.nutritionGuidance.recommendation).toBe("Estimated totals are close to target.");
  });
});
