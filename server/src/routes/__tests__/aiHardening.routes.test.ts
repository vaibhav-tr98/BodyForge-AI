import request from "supertest";
import mongoose from "mongoose";
import app from "../../app";
import { generateToken } from "../../utils/generateToken";
import { AIProvider } from "../../services/aiProvider.service";
import { progressAnalysisService } from "../../services/progressAnalysis.service";
import { nutritionAnalysisService } from "../../services/nutritionAnalysis.service";
import { workoutAnalysisService } from "../../services/workoutAnalysis.service";
import { readinessAnalysisService } from "../../services/readinessAnalysis.service";
import { dailySummaryService } from "../../services/dailySummary.service";
import { aiCoachingService } from "../../services/aiCoaching.service";
import { workoutGeneratorService } from "../../services/workoutGenerator.service";
import { AppError } from "../../errors/AppError";
import { userRepository } from "../../repositories/user.repository";
import { progressService } from "../../services/progress.service";
import { nutritionService } from "../../services/nutrition.service";
import { analyticsService } from "../../services/analytics.service";
import { workoutRecommendationService } from "../../services/workoutRecommendation.service";
import { aiAnalysisCacheRepository } from "../../repositories/aiAnalysisCache.repository";
import { workoutSessionRepository } from "../../repositories/workoutSession.repository";

jest.mock("../../repositories/user.repository");
jest.mock("../../repositories/workoutSession.repository");
jest.mock("../../services/progress.service");
jest.mock("../../services/nutrition.service");
jest.mock("../../services/analytics.service");
jest.mock("../../services/workoutRecommendation.service");
jest.mock("../../repositories/aiAnalysisCache.repository");
jest.mock("../../services/aiProvider.service", () => {
  const actual = jest.requireActual("../../services/aiProvider.service");
  return {
    ...actual,
    AIProvider: {
      ...actual.AIProvider,
      generateStructuredAnalysis: jest.fn(),
      generateNutritionAnalysis: jest.fn(),
      generateWorkoutAnalysis: jest.fn(),
      generateReadinessAnalysis: jest.fn(),
      generateDailySummary: jest.fn(),
      generateCoaching: jest.fn(),
      generateWorkoutPlan: jest.fn(),
    },
  };
});

describe("Analytics HTTP Error Mapping & AI Hardening (2D)", () => {
  const userId = new mongoose.Types.ObjectId().toString();
  const token = generateToken(userId);
  const date = "2026-03-01";

  beforeEach(() => {
    jest.clearAllMocks();
    (aiAnalysisCacheRepository.findValid as jest.Mock).mockResolvedValue(null);
    (userRepository.findById as jest.Mock).mockResolvedValue({
      _id: userId,
      fitnessGoal: "build_muscle",
      experience: "intermediate",
    });
    (progressService.getProgressHistory as jest.Mock).mockResolvedValue([
      { weight: 80, date: "2026-03-02" },
      { weight: 81, date: "2026-03-01" },
    ]);
    (nutritionService.getSummary as jest.Mock).mockResolvedValue({
      date,
      totalCalories: 2000,
      totalProtein: 150,
      totalCarbs: 200,
      totalFat: 60,
    });
    (analyticsService.getTrainingReadiness as jest.Mock).mockResolvedValue({
      overallScore: 85,
      status: "ready",
      recommendation: { reason: "Well recovered" },
      muscleGroups: [],
    });
    (analyticsService.getPersonalRecordsAndInsights as jest.Mock).mockResolvedValue({
      personalRecords: [],
      insights: ["Consistent training"],
    });
    (workoutRecommendationService.getTodayRecommendation as jest.Mock).mockResolvedValue({
      recommendation: null,
    });
    (workoutSessionRepository.getRecentCompletedSessions as jest.Mock).mockResolvedValue([]);
    (workoutSessionRepository.findActiveSession as jest.Mock).mockResolvedValue(null);
  });

  it("maps 429 rate limits, 503 unavailable, 504 timeouts, and 502 invalid outputs across analytics endpoints instead of returning 500", async () => {
    (AIProvider.generateStructuredAnalysis as jest.Mock).mockRejectedValue(
      new Error("Error 429: Too many requests")
    );
    const progressRes = await request(app)
      .get(`/api/analytics/progress-analysis?date=${date}`)
      .set("Authorization", `Bearer ${token}`);
    expect(progressRes.status).toBe(429);

    (AIProvider.generateNutritionAnalysis as jest.Mock).mockRejectedValue(
      new AppError("AI provider timed out", 504, true, "AI_PROVIDER_TIMEOUT")
    );
    const nutritionRes = await request(app)
      .get(`/api/analytics/nutrition-analysis?date=${date}`)
      .set("Authorization", `Bearer ${token}`);
    expect(nutritionRes.status).toBe(504);

    (AIProvider.generateWorkoutAnalysis as jest.Mock).mockRejectedValue(
      new Error("Failed to parse AI response as JSON.")
    );
    const workoutRes = await request(app)
      .get(`/api/analytics/workout-analysis?date=${date}`)
      .set("Authorization", `Bearer ${token}`);
    expect(workoutRes.status).toBe(502);

    (AIProvider.generateCoaching as jest.Mock).mockRejectedValue(
      new Error("RESOURCE_EXHAUSTED: quota exceeded")
    );
    const coachingRes = await request(app)
      .get(`/api/analytics/coaching?date=${date}`)
      .set("Authorization", `Bearer ${token}`);
    expect(coachingRes.status).toBe(429);

    (AIProvider.generateReadinessAnalysis as jest.Mock).mockRejectedValue(
      new Error("503 Service Unavailable")
    );
    const readinessRes = await request(app)
      .get("/api/analytics/readiness-analysis")
      .set("Authorization", `Bearer ${token}`);
    expect(readinessRes.status).toBe(503);

    (AIProvider.generateWorkoutPlan as jest.Mock).mockRejectedValue(
      new AppError("AI provider timed out", 504, true, "AI_PROVIDER_TIMEOUT")
    );
    const genWorkoutRes = await request(app)
      .post("/api/analytics/generate-workout-plan")
      .set("Authorization", `Bearer ${token}`)
      .send({ targetMuscles: "Chest", availableTime: 45, equipment: "Dumbbells" });
    expect(genWorkoutRes.status).toBe(504);

    jest.spyOn(progressAnalysisService, "getProgressAnalysis").mockResolvedValue({
      summary: "ok",
      positives: [],
      attention: [],
      nextAction: "ok",
    });
    jest.spyOn(nutritionAnalysisService, "getNutritionAnalysis").mockResolvedValue({
      summary: "ok",
      positives: [],
      attention: [],
      nextAction: "ok",
    });
    jest.spyOn(workoutAnalysisService, "getWorkoutAnalysis").mockResolvedValue({
      summary: "ok",
      positives: [],
      attention: [],
      nextAction: "ok",
    });
    jest.spyOn(readinessAnalysisService, "getReadinessAnalysis").mockResolvedValue({
      summary: "ok",
      positives: [],
      attention: [],
      nextAction: "ok",
    });
    (AIProvider.generateDailySummary as jest.Mock).mockRejectedValue(
      new Error("Error 429: Rate limit exceeded")
    );
    const summaryRes = await request(app)
      .get(`/api/analytics/daily-summary?date=${date}`)
      .set("Authorization", `Bearer ${token}`);
    expect(summaryRes.status).toBe(429);
  });

  it("propagates 499 cancellation internally via errorMiddleware without returning JSON body", async () => {
    jest.spyOn(aiCoachingService, "getCoaching").mockRejectedValue(
      new AppError("AI request cancelled by client.", 499)
    );
    const res = await request(app)
      .get(`/api/analytics/coaching?date=${date}`)
      .set("Authorization", `Bearer ${token}`);
    expect(res.body).toEqual({});
  });

  it("avoids swallowing 499 cancellation in dailySummaryService", async () => {
    const abortCtrl = new AbortController();
    abortCtrl.abort();
    await expect(
      dailySummaryService.getDailySummary(userId, date, abortCtrl.signal)
    ).rejects.toMatchObject({ statusCode: 499 });
    expect(workoutGeneratorService).toBeDefined();
  });
});
