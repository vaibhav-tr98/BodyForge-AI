import { Request, Response, NextFunction } from "express";
import { cloudinaryService } from "../services/cloudinary.service";
import { AppError } from "../errors/AppError";
import logger from "../utils/logger";

export const uploadController = {
  /**
   * Upload an image to secure user-isolated Cloudinary storage.
   */
  async uploadImage(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.authenticatedUserId;
      if (!userId) {
        throw new AppError("Authentication required.", 401);
      }

      if ((req as any).isAborted) {
        throw new AppError("Upload aborted by client.", 499);
      }

      const processedImage = req.processedImage;
      if (!processedImage || !processedImage.buffer) {
        throw new AppError("No sanitized image data found.", 400);
      }

      // Read optional subfolder parameter (e.g. 'progress', 'meals', 'general').
      // Never accept accessType from client input; the server enforces storage privacy policy.
      const folder = typeof req.body?.folder === "string" ? req.body.folder : "general";

      const uploadResult = await cloudinaryService.uploadImage(processedImage.buffer, {
        userId,
        folder,
      });

      if ((req as any).isAborted || res.writableEnded || res.destroyed) {
        return;
      }

      logger.info("Image successfully ingested and stored in Cloudinary", {
        userId,
        publicId: uploadResult.publicId,
        size: uploadResult.bytes,
        format: uploadResult.format,
        accessType: uploadResult.accessType,
      });

      res.status(200).json({
        success: true,
        data: uploadResult,
      });
    } catch (error) {
      if ((req as any).isAborted || res.writableEnded || res.destroyed) {
        return;
      }
      next(error);
    } finally {
      if (req.file) {
        (req.file as any).buffer = undefined;
      }
      (req as any).processedImage = undefined;
    }
  },

  /**
   * Standardized Deletion API: DELETE /api/upload/image?publicId={publicId}
   * Enforces verified tenant ownership in the service layer.
   */
  async deleteImage(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.authenticatedUserId;
      if (!userId) {
        throw new AppError("Authentication required.", 401);
      }

      const queryPublicId = req.query.publicId;

      // Reject missing, non-string, array (duplicate query params), or empty values
      if (!queryPublicId || typeof queryPublicId !== "string" || !queryPublicId.trim()) {
        throw new AppError("A single 'publicId' query parameter is required.", 400);
      }

      await cloudinaryService.deleteImage(queryPublicId.trim(), userId);

      logger.info("Image asset deleted from Cloudinary", {
        userId,
        publicId: queryPublicId.trim(),
      });

      res.status(200).json({
        success: true,
        message: "Image deleted successfully.",
        data: {
          deleted: true,
        },
      });
    } catch (error) {
      next(error);
    }
  },
};
