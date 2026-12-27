import { Request, Response, NextFunction } from "express";
import { nutritionService } from "../services/nutrition.service";
import { AppError } from "../errors/AppError";
import { foodService } from "../services/food.service";
import { createRequestAbortContext } from "../utils/requestAbort";
import { getOrCreateUploadRequestId } from "../middleware/upload.middleware";
import { idempotencyKeySchema } from "../validation/nutrition.validation";
import logger from "../utils/logger";

const getAuthenticatedUserId = (req: Request, res: Response): string | undefined => {
  if (!(req as any).authenticatedUserId) {
    res.status(401).json({ success: false, message: "Authentication required" });
    return undefined;
  }
  return (req as any).authenticatedUserId;
};

class NutritionController {
  public searchFoods = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const rawQuery = req.query.q;
      if (rawQuery !== undefined && typeof rawQuery !== "string") {
        throw new AppError("Search query parameter 'q' must be a string", 400);
      }
      const query = (rawQuery ?? "").trim();
      if (query.length > 120) {
        throw new AppError("Search query must be at most 120 characters", 400);
      }
      const foods = await foodService.searchFoods(query);
      
      res.status(200).json({
        success: true,
        data: foods,
      });
    } catch (error) {
      next(error);
    }
  };

  public addEntry = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = getAuthenticatedUserId(req, res);
      if (!userId) return;

      const rawIdempotencyHeader = req.headers["idempotency-key"];
      let headerIdempotencyKey: string | undefined;
      if (rawIdempotencyHeader !== undefined) {
        if (typeof rawIdempotencyHeader !== "string") {
          throw new AppError(
            "Idempotency-Key header must be a single string",
            400,
            true,
            "INVALID_IDEMPOTENCY_KEY"
          );
        }
        const trimmedHeader = rawIdempotencyHeader.trim();
        if (trimmedHeader.length > 0) {
          const parsedHeader = idempotencyKeySchema.safeParse(trimmedHeader);
          if (!parsedHeader.success) {
            throw new AppError(
              parsedHeader.error.issues[0]?.message || "Invalid Idempotency-Key header",
              400,
              true,
              "INVALID_IDEMPOTENCY_KEY"
            );
          }
          headerIdempotencyKey = parsedHeader.data;
        }
      }

      const { entry, replayed } = await nutritionService.addEntryWithIdempotency(
        userId,
        req.body,
        headerIdempotencyKey
      );

      res.status(replayed ? 200 : 201).json({
        success: true,
        data: entry,
      });
    } catch (error) {
      next(error);
    }
  };

  public getEntries = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = getAuthenticatedUserId(req, res);
      if (!userId) return;
      
      const { date } = req.query;
      
      if (!date || typeof date !== 'string') {
        throw new AppError("Date query parameter is required", 400);
      }
      
      const entries = await nutritionService.getEntriesByDate(userId, date);
      
      res.status(200).json({
        success: true,
        data: entries,
      });
    } catch (error) {
      next(error);
    }
  };

  public updateEntry = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = getAuthenticatedUserId(req, res);
      if (!userId) return;
      
      const { id } = req.params;
      const updatedEntry = await nutritionService.updateEntry(userId, id as string, req.body);
      
      res.status(200).json({
        success: true,
        data: updatedEntry,
      });
    } catch (error) {
      next(error);
    }
  };

  public deleteEntry = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = getAuthenticatedUserId(req, res);
      if (!userId) return;
      
      const { id } = req.params;
      await nutritionService.deleteEntry(userId, id as string);
      
      res.status(200).json({
        success: true,
        data: null,
      });
    } catch (error) {
      next(error);
    }
  };

  public getHistory = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = getAuthenticatedUserId(req, res);
      if (!userId) return;

      const { startDate, endDate, days, timezone } = req.query;
      const history = await nutritionService.getHistory(
        userId,
        startDate as string | undefined,
        endDate as string | undefined,
        days ? Number(days) : undefined,
        timezone as string | undefined
      );

      res.status(200).json({
        success: true,
        data: history,
      });
    } catch (error) {
      next(error);
    }
  };

  public getSummary = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = getAuthenticatedUserId(req, res);
      if (!userId) return;
      
      const { date } = req.query;
      
      if (!date || typeof date !== 'string') {
        throw new AppError("Date query parameter is required", 400);
      }
      
      const summary = await nutritionService.getSummary(userId, date);
      
      res.status(200).json({
        success: true,
        data: summary,
      });
    } catch (error) {
      next(error);
    }
  };

  public getTodayOverview = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = getAuthenticatedUserId(req, res);
      if (!userId) return;
      
      const dateStr = req.query.date as string;
      if (!dateStr || typeof dateStr !== 'string') {
        throw new AppError("Date query parameter is required (YYYY-MM-DD)", 400);
      }
      
      const overview = await nutritionService.getTodayOverview(userId, dateStr);
      
      res.status(200).json({
        success: true,
        data: overview,
      });
    } catch (error) {
      next(error);
    }
  };

  /**
   * Analyzes an uploaded, sanitized meal image without automatically creating a nutrition log.
   * Enforces authenticated user identity and propagates HTTP disconnect cancellation.
   */
  public analyzeMealImage = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const requestId = getOrCreateUploadRequestId(req);
    const startedAt = Date.now();
    if (!res.headersSent && typeof res.setHeader === "function") {
      res.setHeader("X-Request-Id", requestId);
    }

    const abortController = new AbortController();
    const onDisconnect = () => {
      if (!res.writableEnded && !res.writableFinished) {
        abortController.abort();
      }
    };
    const onReqAborted = () => {
      if (!res.writableEnded && !res.writableFinished) {
        abortController.abort();
      }
    };
    res.on("close", onDisconnect);
    req.on("aborted", onReqAborted);

    try {
      const userId = getAuthenticatedUserId(req, res);
      if (!userId) return;

      if ((req as any).isAborted || abortController.signal.aborted) {
        throw new AppError("Upload aborted by client.", 499);
      }

      const processedImage = req.processedImage;
      if (!processedImage || !processedImage.buffer) {
        throw new AppError("No sanitized image data found.", 400);
      }

      const result = await nutritionService.analyzeMealImage(
        userId,
        processedImage,
        abortController.signal
      );

      if (
        abortController.signal.aborted ||
        (req as any).isAborted ||
        res.writableEnded ||
        res.destroyed
      ) {
        return;
      }

      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (error) {
      if (abortController.signal.aborted || res.writableEnded || res.destroyed) {
        logger.info("Meal image analysis aborted before response completion", {
          requestId,
          durationMs: Date.now() - startedAt,
        });
        return;
      }
      logger.warn("Meal image analysis request failed", {
        requestId,
        stage: "analyzeMealImage",
        durationMs: Date.now() - startedAt,
        statusCode: error instanceof AppError ? error.statusCode : 500,
        errorCode: error instanceof AppError ? error.code : undefined,
        mimeType: req.processedImage?.mimeType,
        sizeBytes: req.processedImage?.size,
      });
      next(error);
    } finally {
      res.removeListener("close", onDisconnect);
      req.removeListener("aborted", onReqAborted);
      if (req.file) {
        (req.file as any).buffer = undefined;
      }
      (req as any).processedImage = undefined;
    }
  };

  analyzeLog = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const reqAbort = createRequestAbortContext(req, res);
    try {
      const { text } = req.body;
      const result = await nutritionService.analyzeLog(text, reqAbort.signal);
      if (reqAbort.isDisconnected()) {
        return;
      }
      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (error) {
      if (reqAbort.isDisconnected()) {
        return;
      }
      next(error);
    } finally {
      reqAbort.cleanup();
    }
  };

  public setDayTrackingStatus = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = getAuthenticatedUserId(req, res);
      if (!userId) return;

      const { date, trackingStatus } = req.body;
      const result = await nutritionService.setDayTrackingStatus(userId, date, trackingStatus);
      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  };
}

export const nutritionController = new NutritionController();
