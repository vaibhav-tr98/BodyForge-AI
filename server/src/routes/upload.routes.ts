import { Router } from "express";
import { authenticate } from "../middleware/auth.middleware";
import { uploadLimiter } from "../middleware/rateLimit.middleware";
import { uploadConcurrencyLimiter } from "../middleware/uploadConcurrency.middleware";
import {
  uploadSingleImage,
  handleImageSanitization,
} from "../middleware/upload.middleware";
import { uploadController } from "../controllers/upload.controller";

const router = Router();

// Single image upload route:
// Pipeline ordering: authenticate -> uploadLimiter -> uploadConcurrencyLimiter -> uploadSingleImage -> handleImageSanitization -> uploadController.uploadImage
router.post(
  "/image",
  authenticate,
  uploadLimiter,
  uploadConcurrencyLimiter,
  uploadSingleImage,
  handleImageSanitization,
  uploadController.uploadImage
);

// Standardized deletion route:
// Contract: DELETE /api/upload/image?publicId={encodedPublicId}
router.delete(
  "/image",
  authenticate,
  uploadLimiter,
  uploadController.deleteImage
);

export default router;
