import type { ProcessedImage } from "../middleware/upload.middleware";

declare global {
  namespace Express {
    interface Request {
      authenticatedUserId?: string;
      processedImage?: ProcessedImage;
      processedImages?: ProcessedImage[];
    }
  }
}

export {};
