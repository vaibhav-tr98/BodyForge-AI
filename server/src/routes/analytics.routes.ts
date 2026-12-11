import { Router } from "express";
import { analyticsLimiter, coachingLimiter, readLimiter } from "../middleware/rateLimit.middleware";
import { analyticsController } from "../controllers/analytics.controller";
import { authenticate } from "../middleware/auth.middleware";
import { validateParams, validateQuery } from "../middleware/validation.middleware";
import { getExerciseProgressSchema, dateQuerySchema, activityQuerySchema, dashboardQuerySchema } from "../validation/analytics.validation";
import { validateWorkoutGeneratorRequest } from "../validation/workoutGenerator.validation";

const router = Router();

// All analytics routes require authentication
router.use(authenticate);

router.get("/coaching", coachingLimiter, validateQuery(dateQuerySchema), analyticsController.getCoaching);
router.get("/dashboard", readLimiter, validateQuery(dashboardQuerySchema), analyticsController.getDashboard);
router.get("/activity", readLimiter, validateQuery(activityQuerySchema), analyticsController.getWorkoutActivity);
router.get("/readiness", readLimiter, analyticsController.getTrainingReadiness);
router.get("/personal-records", readLimiter, analyticsController.getPersonalRecords);
router.get("/personal-records/:exerciseName", readLimiter, validateParams(getExerciseProgressSchema), analyticsController.getPersonalRecordByExercise);
router.get("/exercise/:exerciseName", readLimiter, validateParams(getExerciseProgressSchema), analyticsController.getExercise);
router.get("/insight", readLimiter, validateQuery(dateQuerySchema), analyticsController.getInsight);
router.get("/progress-insight", readLimiter, validateQuery(dateQuerySchema), analyticsController.getProgressInsight);
router.get("/progress-analysis", analyticsLimiter, validateQuery(dateQuerySchema), analyticsController.getProgressAnalysis);
router.get("/nutrition-analysis", analyticsLimiter, validateQuery(dateQuerySchema), analyticsController.getNutritionAnalysis);
router.get("/workout-analysis", analyticsLimiter, validateQuery(dateQuerySchema), analyticsController.getWorkoutAnalysis);
router.get("/readiness-analysis", analyticsLimiter, analyticsController.getReadinessAnalysis);
router.get("/daily-summary", analyticsLimiter, validateQuery(dateQuerySchema), analyticsController.getDailySummary);
router.post("/generate-workout-plan", analyticsLimiter, validateWorkoutGeneratorRequest, analyticsController.generateWorkoutPlan);

export default router;
