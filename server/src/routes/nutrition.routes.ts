import { Router } from "express";
import { nutritionController } from "../controllers/nutrition.controller";
import { validateRequest } from "../middleware/validation.middleware";
import { authenticate } from "../middleware/auth.middleware";
import {
  createNutritionEntrySchema,
  updateNutritionEntrySchema,
  getNutritionByDateSchema,
  getNutritionHistorySchema,
  searchFoodsSchema,
  analyzeLogSchema,
  updateDayTrackingStatusSchema
} from "../validation/nutrition.validation";
import {
  nutritionNlpLimiter,
  uploadLimiter,
} from "../middleware/rateLimit.middleware";
import { uploadConcurrencyLimiter } from "../middleware/uploadConcurrency.middleware";
import {
  uploadSingleImage,
  handleImageSanitization,
} from "../middleware/upload.middleware";

const router = Router();

// All routes require authentication
router.use(authenticate);

router.get("/foods/search", validateRequest(searchFoodsSchema), nutritionController.searchFoods);
router.post("/analyze-log", nutritionNlpLimiter, validateRequest(analyzeLogSchema), nutritionController.analyzeLog);
router.post(
  "/analyze-meal-image",
  uploadLimiter,
  nutritionNlpLimiter,
  uploadConcurrencyLimiter,
  uploadSingleImage,
  handleImageSanitization,
  nutritionController.analyzeMealImage
);
router.post("/", validateRequest(createNutritionEntrySchema), nutritionController.addEntry);
router.get("/today-overview", validateRequest(getNutritionByDateSchema), nutritionController.getTodayOverview);
router.put("/day-status", validateRequest(updateDayTrackingStatusSchema), nutritionController.setDayTrackingStatus);
router.get("/history", validateRequest(getNutritionHistorySchema), nutritionController.getHistory);
router.get("/", validateRequest(getNutritionByDateSchema), nutritionController.getEntries);
router.get("/summary", validateRequest(getNutritionByDateSchema), nutritionController.getSummary);
router.patch("/:id", validateRequest(updateNutritionEntrySchema), nutritionController.updateEntry);
router.delete("/:id", nutritionController.deleteEntry);

export default router;
