import { Request, Response, NextFunction } from "express";
import { randomUUID } from "crypto";
import multer from "multer";
import sharp from "sharp";
import { env } from "../config/env";
import { AppError } from "../errors/AppError";
import logger from "../utils/logger";
import {
  detectImageSignature,
  SupportedImageFormat,
} from "../utils/vision/imagePayload.util";

const SAFE_REQUEST_ID_PATTERN = /^[a-zA-Z0-9._-]{1,64}$/;

export function getOrCreateUploadRequestId(req: Request): string {
  const existing = (req as any).requestId;
  if (typeof existing === "string" && SAFE_REQUEST_ID_PATTERN.test(existing)) {
    return existing;
  }

  const headerVal =
    typeof req.headers?.["x-request-id"] === "string"
      ? req.headers["x-request-id"].trim()
      : "";
  const resolved = SAFE_REQUEST_ID_PATTERN.test(headerVal)
    ? headerVal
    : randomUUID().slice(0, 12);
  (req as any).requestId = resolved;
  return resolved;
}

// ---------------------------------------------------------------------------
// Constants & Configuration
// ---------------------------------------------------------------------------

export const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB
export const ALLOWED_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export type SupportedMimeType = typeof ALLOWED_MIME_TYPES[number];
export type { SupportedImageFormat };
export { detectImageSignature };

export interface ProcessedImage {
  buffer: Buffer;
  format: SupportedImageFormat;
  mimeType: string;
  width: number;
  height: number;
  size: number;
}

// ---------------------------------------------------------------------------
// Sharp Image Processing & Sanitization
// ---------------------------------------------------------------------------

export interface ImageProcessingOptions {
  maxWidth?: number;
  maxHeight?: number;
  maxInputPixels?: number;
  format?: "jpeg" | "webp" | "png";
  quality?: number;
}

/**
 * Normalizes, strips EXIF (including GPS), auto-rotates, and resizes image buffers safely.
 * Restricts input to a single frame (pages: 1, page: 0) to prevent animated WebP or
 * multi-page TIFF denial-of-service memory exhaustion.
 */
export async function processAndSanitizeImage(
  buffer: Buffer,
  options?: ImageProcessingOptions
): Promise<ProcessedImage> {
  const detectedFormat = detectImageSignature(buffer);
  if (!detectedFormat) {
    throw new AppError("Invalid image format. Only JPEG, PNG, and WebP are allowed.", 400);
  }

  const maxWidth = options?.maxWidth ?? 1920;
  const maxHeight = options?.maxHeight ?? 1920;
  const maxInputPixels = options?.maxInputPixels ?? env.maxInputPixels ?? 25_000_000;
  const targetFormat = options?.format ?? (detectedFormat === "png" ? "png" : detectedFormat === "webp" ? "webp" : "jpeg");
  const quality = options?.quality ?? 85;

  try {
    // Sharp instance with configurable decompression-bomb protection and single frame constraint
    const pipeline = sharp(buffer, {
      failOn: "error",
      limitInputPixels: maxInputPixels,
      pages: 1,
      page: 0,
    });

    // 1. Auto-rotate based on EXIF orientation BEFORE stripping
    pipeline.rotate();

    // 2. Bound dimensions without upscaling smaller images
    pipeline.resize({
      width: maxWidth,
      height: maxHeight,
      fit: "inside",
      withoutEnlargement: true,
    });

    // 3. Compress to target format without metadata (strips all EXIF, GPS, camera details)
    if (targetFormat === "webp") {
      pipeline.webp({ quality, effort: 4 });
    } else if (targetFormat === "png") {
      pipeline.png({ compressionLevel: 8 });
    } else {
      pipeline.jpeg({ quality, mozjpeg: true });
    }

    const { data, info } = await pipeline.toBuffer({ resolveWithObject: true });

    const mimeType =
      targetFormat === "png"
        ? "image/png"
        : targetFormat === "webp"
        ? "image/webp"
        : "image/jpeg";

    return {
      buffer: data,
      format: targetFormat,
      mimeType,
      width: info.width,
      height: info.height,
      size: data.length,
    };
  } catch (error: any) {
    if (error instanceof AppError) {
      throw error;
    }
    const errorMsg = error?.message || "";
    if (errorMsg.includes("exceeds pixel limit") || errorMsg.includes("limitInputPixels")) {
      logger.warn("Sharp rejected image exceeding maximum input pixel limit", {
        limit: maxInputPixels,
        error: errorMsg,
      });
      throw new AppError(
        `Image dimensions exceed the maximum allowed limit of ${Math.round(maxInputPixels / 1_000_000)} megapixels.`,
        400
      );
    }
    logger.warn("Sharp image sanitization failed", { error: errorMsg });
    throw new AppError("Failed to process image: file is corrupted or malformed.", 400);
  }
}

// ---------------------------------------------------------------------------
// Multer Configuration (Memory Storage with Explicit Field Limits)
// ---------------------------------------------------------------------------

const storage = multer.memoryStorage();

const multerFileFilter: multer.Options["fileFilter"] = (_req, file, cb) => {
  const rawMime = (file.mimetype || "").toLowerCase().trim();
  const mimetype = rawMime === "image/jpg" ? "image/jpeg" : rawMime;
  const originalname = (file.originalname || "").toLowerCase();

  const hasAllowedMime = ALLOWED_MIME_TYPES.includes(mimetype as SupportedMimeType);
  const hasAllowedExt = /\.(jpe?g|png|webp)$/i.test(originalname);

  if (hasAllowedMime && hasAllowedExt) {
    cb(null, true);
  } else {
    cb(new AppError("Unsupported file type. Only JPEG, PNG, and WebP are allowed.", 400));
  }
};

const singleUploadLimits: multer.Options["limits"] = {
  fileSize: MAX_FILE_SIZE_BYTES,
  files: 1, // Strictly single file for /image
  fields: 5, // Maximum 5 non-file fields (e.g. folder, accessType)
  fieldSize: 64 * 1024, // 64 KB max non-file field value size
};

const multerSingleInstance = multer({
  storage,
  limits: singleUploadLimits,
  fileFilter: multerFileFilter,
});

const multipleUploadLimits = (maxCount: number): multer.Options["limits"] => ({
  fileSize: MAX_FILE_SIZE_BYTES,
  files: maxCount,
  fields: 5,
  fieldSize: 64 * 1024,
});

// ---------------------------------------------------------------------------
// Exported Express Middlewares
// ---------------------------------------------------------------------------

/**
 * Middleware: Ingest a single image uploaded under the 'image' field.
 */
export const uploadSingleImage = (req: Request, res: Response, next: NextFunction): void => {
  const requestId = getOrCreateUploadRequestId(req);
  if (!res.headersSent && typeof res.setHeader === "function") {
    res.setHeader("X-Request-Id", requestId);
  }

  if ((req as any).isAborted) {
    return next(new AppError("Upload aborted by client.", 499));
  }

  const upload = multerSingleInstance.single("image");

  upload(req, res, (err: any) => {
    if (err) {
      if (err instanceof multer.MulterError) {
        logger.warn("Multipart upload rejected by Multer", {
          requestId,
          stage: "multer_single_upload",
          multerCode: err.code,
          field: err.field,
        });
        if (err.code === "LIMIT_FILE_SIZE") {
          return next(new AppError("File size exceeds 10MB limit.", 400));
        }
        if (err.code === "LIMIT_FILE_COUNT") {
          return next(new AppError("Too many files uploaded. Expected a single image.", 400));
        }
        if (err.code === "LIMIT_UNEXPECTED_FILE") {
          return next(new AppError(`Unexpected field "${err.field}". Use "image".`, 400));
        }
        if (
          err.code === "LIMIT_FIELD_KEY" ||
          err.code === "LIMIT_FIELD_VALUE" ||
          err.code === "LIMIT_FIELD_COUNT"
        ) {
          return next(new AppError("Multipart field limit exceeded.", 400));
        }
        return next(new AppError(`Upload error: ${err.message}`, 400));
      }
      logger.warn("Image upload filter rejected request", {
        requestId,
        stage: "multer_file_filter",
        statusCode: err instanceof AppError ? err.statusCode : 400,
      });
      return next(err);
    }

    if (!req.file) {
      logger.warn("Multipart upload completed without image file", {
        requestId,
        stage: "multer_missing_file",
      });
      return next(new AppError("No image file provided in request.", 400));
    }

    next();
  });
};

/**
 * Middleware: Ingest up to `maxCount` images uploaded under the 'photos' field.
 */
export const uploadMultipleImages = (maxCount: number = 3) => {
  return (req: Request, res: Response, next: NextFunction): void => {
    if ((req as any).isAborted) {
      return next(new AppError("Upload aborted by client.", 499));
    }

    const upload = multer({
      storage,
      limits: multipleUploadLimits(maxCount),
      fileFilter: multerFileFilter,
    }).array("photos", maxCount);

    upload(req, res, (err: any) => {
      if (err) {
        if (err instanceof multer.MulterError) {
          if (err.code === "LIMIT_FILE_SIZE") {
            return next(new AppError("One or more files exceed the 10MB limit.", 400));
          }
          if (err.code === "LIMIT_UNEXPECTED_FILE" || err.code === "LIMIT_FILE_COUNT") {
            return next(new AppError(`Maximum of ${maxCount} files allowed under "photos".`, 400));
          }
          if (
            err.code === "LIMIT_FIELD_KEY" ||
            err.code === "LIMIT_FIELD_VALUE" ||
            err.code === "LIMIT_FIELD_COUNT"
          ) {
            return next(new AppError("Multipart field limit exceeded.", 400));
          }
          return next(new AppError(`Upload error: ${err.message}`, 400));
        }
        return next(err);
      }

      if (!req.files || !Array.isArray(req.files) || req.files.length === 0) {
        return next(new AppError("No files provided in request.", 400));
      }

      next();
    });
  };
};

/**
 * Middleware: Verifies magic bytes, normalizes orientation, strips EXIF, and resizes single image.
 */
export const handleImageSanitization = async (
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if ((req as any).isAborted) {
      if (req.file) {
        (req.file as any).buffer = undefined;
      }
      return next(new AppError("Upload aborted by client.", 499));
    }

    if (!req.file || !req.file.buffer) {
      return next(new AppError("No file buffer available for sanitization.", 400));
    }

    const processed = await processAndSanitizeImage(req.file.buffer);

    // Overwrite the raw buffer with the sanitized, EXIF-free buffer
    req.file.buffer = processed.buffer;
    req.file.size = processed.size;
    req.file.mimetype = processed.mimeType;

    // Attach processed image descriptor to request
    (req as any).processedImage = processed;

    next();
  } catch (error) {
    if (req.file) {
      (req.file as any).buffer = undefined;
    }
    (req as any).processedImage = undefined;
    next(error);
  }
};

/**
 * Middleware: Verifies magic bytes and sanitizes multiple images in parallel.
 */
export const handleMultipleImageSanitization = async (
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if ((req as any).isAborted) {
      if (Array.isArray(req.files)) {
        for (const f of req.files) {
          (f as any).buffer = undefined;
        }
      }
      return next(new AppError("Upload aborted by client.", 499));
    }

    const files = req.files as Express.Multer.File[];
    if (!files || !Array.isArray(files) || files.length === 0) {
      return next(new AppError("No files available for sanitization.", 400));
    }

    const sanitizedImages: ProcessedImage[] = [];

    for (const file of files) {
      const processed = await processAndSanitizeImage(file.buffer);
      file.buffer = processed.buffer;
      file.size = processed.size;
      file.mimetype = processed.mimeType;
      sanitizedImages.push(processed);
    }

    (req as any).processedImages = sanitizedImages;
    next();
  } catch (error) {
    if (Array.isArray(req.files)) {
      for (const f of req.files) {
        (f as any).buffer = undefined;
      }
    }
    (req as any).processedImages = undefined;
    next(error);
  }
};
