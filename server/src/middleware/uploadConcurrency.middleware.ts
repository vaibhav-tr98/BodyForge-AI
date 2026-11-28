import { Request, Response, NextFunction } from "express";
import { env } from "../config/env";
import logger from "../utils/logger";

/**
 * In-process semaphore guarding Node.js memory from concurrent multipart buffering
 * and Sharp image decompression spikes.
 *
 * NOTE: This is a bounded in-process safeguard for the local Node.js process heap,
 * not a distributed global concurrency ceiling across horizontally scaled clusters.
 */
export class UploadConcurrencyLimiter {
  private activeCount: number = 0;
  private readonly maxConcurrent: number;

  constructor(maxConcurrent: number = 2) {
    this.maxConcurrent = Math.max(1, maxConcurrent);
  }

  public getActiveCount(): number {
    return this.activeCount;
  }

  public getMaxConcurrent(): number {
    return this.maxConcurrent;
  }

  public middleware = (req: Request, res: Response, next: NextFunction): void => {
    if (this.activeCount >= this.maxConcurrent) {
      logger.warn("Upload concurrency ceiling reached; rejecting incoming upload request", {
        activeCount: this.activeCount,
        maxConcurrent: this.maxConcurrent,
        ip: req.ip,
      });

      res.setHeader("Retry-After", "2");
      res.status(429).json({
        success: false,
        message:
          "Server is currently processing the maximum number of concurrent image uploads. Please retry in a few moments.",
      });
      return;
    }

    this.activeCount++;
    let released = false;

    const release = () => {
      if (!released) {
        released = true;
        this.activeCount = Math.max(0, this.activeCount - 1);
        res.removeListener("finish", release);
        res.removeListener("close", onDisconnect);
      }
    };

    const onDisconnect = () => {
      if (!res.writableEnded) {
        logger.info("Client disconnected during image upload lifecycle", {
          ip: req.ip,
          userId: (req as any).authenticatedUserId,
        });
        (req as any).isAborted = true;
      }
      release();
    };

    // Release permit on normal completion or error response
    res.on("finish", release);
    // Release permit if client closes/aborts connection prematurely
    res.on("close", onDisconnect);

    next();
  };
}

export const uploadConcurrencyLimiter = new UploadConcurrencyLimiter(
  env.maxConcurrentUploads
).middleware;
