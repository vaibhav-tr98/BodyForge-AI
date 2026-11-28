import { AppError } from "../../errors/AppError";
import { classifyGeminiError } from "../aiProvider.service";

export type VisionErrorCode =
  | "INVALID_IMAGE_INPUT"
  | "UNSUPPORTED_IMAGE_FORMAT"
  | "IMAGE_TOO_LARGE"
  | "INVALID_IMAGE_DIMENSIONS"
  | "INVALID_TASK_CONFIG"
  | "REQUEST_CANCELLED"
  | "PROVIDER_TIMEOUT"
  | "PROVIDER_RATE_LIMIT"
  | "PROVIDER_QUOTA_EXHAUSTED"
  | "PROVIDER_UNAVAILABLE"
  | "SAFETY_BLOCKED"
  | "INVALID_STRUCTURED_OUTPUT"
  | "VISION_INTERNAL_ERROR";

export class VisionError extends AppError {
  readonly code: VisionErrorCode;

  constructor(
    message: string,
    statusCode: number,
    code: VisionErrorCode,
    isOperational = true
  ) {
    super(message, statusCode, isOperational, code);
    this.name = "VisionError";
    this.code = code;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export class VisionInputError extends VisionError {
  constructor(message: string, statusCode = 400, code: VisionErrorCode = "INVALID_IMAGE_INPUT") {
    super(message, statusCode, code);
    this.name = "VisionInputError";
  }
}

export class VisionTaskError extends VisionError {
  constructor(message: string, statusCode = 400) {
    super(message, statusCode, "INVALID_TASK_CONFIG");
    this.name = "VisionTaskError";
  }
}

export class VisionTimeoutError extends VisionError {
  constructor(message = "Vision provider request timed out.") {
    super(message, 504, "PROVIDER_TIMEOUT");
    this.name = "VisionTimeoutError";
  }
}

export class VisionCancelledError extends VisionError {
  constructor(message = "Vision provider request was cancelled.") {
    super(message, 499, "REQUEST_CANCELLED");
    this.name = "VisionCancelledError";
  }
}

export class VisionRateLimitError extends VisionError {
  readonly retryAfterMs: number | null;

  constructor(
    message = "Vision provider rate limit exceeded. Please try again shortly.",
    retryAfterMs: number | null = null
  ) {
    super(message, 429, "PROVIDER_RATE_LIMIT");
    this.name = "VisionRateLimitError";
    this.retryAfterMs = retryAfterMs;
  }
}

export class VisionQuotaExceededError extends VisionError {
  constructor(message = "AI vision quota is temporarily exhausted. Please try again later.") {
    super(message, 503, "PROVIDER_QUOTA_EXHAUSTED");
    this.name = "VisionQuotaExceededError";
  }
}

export class VisionUnavailableError extends VisionError {
  constructor(message = "Vision model is currently unavailable or overloaded. Please try again.") {
    super(message, 503, "PROVIDER_UNAVAILABLE");
    this.name = "VisionUnavailableError";
  }
}

export class VisionSafetyBlockedError extends VisionError {
  readonly details?: unknown;

  constructor(
    message = "The image could not be processed due to safety or content restrictions.",
    details?: unknown
  ) {
    super(message, 422, "SAFETY_BLOCKED");
    this.name = "VisionSafetyBlockedError";
    this.details = details;
  }
}

export class VisionOutputValidationError extends VisionError {
  readonly details?: unknown;

  constructor(
    message = "Vision model output did not match expected structured schema.",
    details?: unknown
  ) {
    super(message, 502, "INVALID_STRUCTURED_OUTPUT");
    this.name = "VisionOutputValidationError";
    this.details = details;
  }
}

export class VisionInternalError extends VisionError {
  constructor(message = "An internal error occurred while processing the vision request.") {
    super(message, 500, "VISION_INTERNAL_ERROR");
    this.name = "VisionInternalError";
  }
}

/**
 * Normalizes an unknown provider error into a standardized VisionError,
 * preventing stack traces, raw prompts, or API credentials from leaking.
 */
export function normalizeProviderError(error: unknown): VisionError {
  if (error instanceof VisionError) {
    return error;
  }

  const classified = classifyGeminiError(error);
  const msg = error instanceof Error ? error.message : String(error);
  const lowerMsg = msg.toLowerCase();

  if (
    (error instanceof Error && error.name === "AbortError") ||
    lowerMsg.includes("aborted") ||
    lowerMsg.includes("cancelled") ||
    lowerMsg.includes("canceled")
  ) {
    return new VisionCancelledError();
  }

  if (lowerMsg.includes("timeout") || lowerMsg.includes("timed out") || lowerMsg.includes("deadline")) {
    return new VisionTimeoutError();
  }

  if (lowerMsg.includes("safety") || lowerMsg.includes("blocklist") || lowerMsg.includes("blocked")) {
    return new VisionSafetyBlockedError();
  }

  if (classified.isQuotaExhausted) {
    return new VisionQuotaExceededError();
  }

  if (classified.isRateLimit) {
    return new VisionRateLimitError(undefined, classified.retryAfterMs);
  }

  if (classified.isServerError) {
    return new VisionUnavailableError();
  }

  return new VisionInternalError();
}
