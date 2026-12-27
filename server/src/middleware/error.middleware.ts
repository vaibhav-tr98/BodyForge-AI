import { ErrorRequestHandler } from "express";
import { ZodError } from "zod";
import { MongoServerError } from "mongodb";
import { Error as MongooseError } from "mongoose";
import { AppError } from "../errors/AppError";
import { env } from "../config/env";
import { extractSafeErrorMetadata, redactString, sanitize } from "../utils/logSanitizer";
import logger from "../utils/logger";

export interface ValidationErrorDetail {
  field: string;
  message: string;
}

const getIssueField = (issue: { path?: readonly PropertyKey[] }): string => {
  if (issue.path && issue.path.length > 0) {
    return issue.path.map(String).join(".");
  }

  const issueObj = issue as unknown as { keys?: unknown[] };
  if (Array.isArray(issueObj.keys) && issueObj.keys.length > 0) {
    return issueObj.keys.map(String).join(", ");
  }

  return "request";
};

const getSafeRequestPath = (req: { baseUrl?: string; path?: string }): string | undefined => {
  const base = typeof req?.baseUrl === "string" ? req.baseUrl : "";
  const routePath = typeof req?.path === "string" ? req.path : "";
  const combined = `${base}${routePath}`;
  return combined || undefined;
};

export const errorMiddleware: ErrorRequestHandler = (err, req, res, next) => {
  if (res.writableEnded || res.destroyed) {
    return;
  }

  if (res.headersSent) {
    next(err);
    return;
  }

  if (err instanceof AppError && err.statusCode === 499) {
    logger.info("Client disconnected before response completed");
    if (typeof res.end === "function" && !res.writableEnded && !res.destroyed) {
      res.end();
    }
    return;
  }

  if (
    typeof err === "object" &&
    err !== null &&
    (err as { type?: unknown }).type === "entity.too.large"
  ) {
    res.status(413).json({ success: false, message: "Payload Too Large" });
    return;
  }

  if (err instanceof AppError) {
    const exposeDetails =
      err.name === "AppError" &&
      typeof err.details === "object" &&
      err.details !== null;
    res.status(err.statusCode).json({
      success: false,
      message: err.message,
      ...(err.code ? { code: err.code } : {}),
      ...(exposeDetails ? { details: err.details } : {}),
    });
    return;
  }

  if (err instanceof ZodError) {
    const errors: ValidationErrorDetail[] = err.issues.map((issue) => ({
      field: getIssueField(issue),
      message: issue.message,
    }));

    const firstMessage = err.issues[0]?.message || "Validation failed";

    logger.warn(`Validation error: ${redactString(firstMessage)}`, {
      errors: sanitize(errors),
    });

    res.status(400).json({
      success: false,
      message: firstMessage,
      errors,
    });
    return;
  }

  if (err instanceof MongoServerError && err.code === 11000) {
    res.status(409).json({
      success: false,
      message: "Resource already exists",
    });
    return;
  }

  if (err instanceof MongooseError.CastError) {
    res.status(400).json({
      success: false,
      message: "Invalid resource identifier",
    });
    return;
  }

  if (err instanceof MongooseError.ValidationError) {
    const errors: ValidationErrorDetail[] = Object.values(err.errors).map(
      (e: { path: string; message: string }) => ({
        field: e.path,
        message: e.message,
      })
    );

    const firstMessage =
      Object.values(err.errors)[0]?.message || "Validation failed";

    logger.warn(`Mongoose validation error: ${redactString(firstMessage)}`, {
      errors: sanitize(errors),
    });

    res.status(400).json({
      success: false,
      message: firstMessage,
      errors,
    });
    return;
  }

  const safeErrorMeta = extractSafeErrorMetadata(
    err,
    {
      method: typeof req?.method === "string" ? req.method : undefined,
      path: req ? getSafeRequestPath(req) : undefined,
    },
    {
      includeStack: env.nodeEnv === "development",
    }
  );

  logger.error("Unexpected application error", safeErrorMeta);

  res.status(500).json({
    success: false,
    message: "Internal server error",
  });
};

export default errorMiddleware;
