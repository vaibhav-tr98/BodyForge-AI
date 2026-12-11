import { AppError } from "../errors/AppError";

export interface GeminiErrorClassification {
  isQuotaExhausted: boolean;
  isRateLimit: boolean;
  isServerError: boolean;
  isRetryable: boolean;
  retryAfterMs: number | null;
}

/**
 * Classify a Gemini error to determine quota/rate-limit status.
 * isQuotaExhausted = true means the daily/monthly quota is spent.
 */
export function classifyGeminiError(error: unknown): GeminiErrorClassification {
  const result: GeminiErrorClassification = {
    isQuotaExhausted: false,
    isRateLimit: false,
    isServerError: false,
    isRetryable: false,
    retryAfterMs: null,
  };

  if (!(error instanceof Error)) {
    return result;
  }

  const msg = error.message.toLowerCase();

  // Also check full serialized string for retry delay and other keys
  const fullString =
    String(error).toLowerCase() +
    " " +
    JSON.stringify(error, Object.getOwnPropertyNames(error)).toLowerCase();

  // Extract RetryInfo.retryDelay e.g., "35s", "6s"
  const retryMatch =
    fullString.match(/retrydelay.*?(\d+)s/i) ||
    fullString.match(/retrydelay['"\s:]+(\d+)s/i);
  if (retryMatch && retryMatch[1]) {
    result.retryAfterMs = parseInt(retryMatch[1], 10) * 1000;
  }

  if (
    msg.includes("503") ||
    msg.includes("unavailable") ||
    msg.includes("high demand") ||
    msg.includes("overloaded")
  ) {
    result.isServerError = true;
    result.isRetryable = true;
  } else if (
    msg.includes("generate_content_free_tier_requests") ||
    msg.includes("resource_exhausted") ||
    msg.includes("explicit quota exhaustion")
  ) {
    result.isQuotaExhausted = true;
    result.isRetryable = false;
  } else if (msg.includes("429") || msg.includes("rate limit") || msg.includes("rpm")) {
    result.isRateLimit = true;
    result.isRetryable = true;
  }

  return result;
}

/**
 * Normalizes Gemini/provider errors into typed AppError instances with accurate HTTP status codes
 * (`499` cancellation, `504` timeout, `429` quota/rate-limit, `502` malformed output, `503` unavailable).
 */
export function normalizeGeminiError(
  error: unknown,
  defaultUnavailableMessage = "AI service is temporarily unavailable."
): AppError {
  if (error instanceof AppError) {
    return error;
  }

  const classified = classifyGeminiError(error);
  const errorCode =
    typeof error === "object" && error !== null && "code" in error
      ? String((error as { code?: unknown }).code || "")
      : "";
  const msg = error instanceof Error ? error.message : String(error);
  const lowerMsg = msg.toLowerCase();

  if (
    (error instanceof Error && error.name === "AbortError") ||
    lowerMsg.includes("aborted") ||
    lowerMsg.includes("cancelled") ||
    lowerMsg.includes("canceled")
  ) {
    return new AppError("AI request cancelled by client.", 499, true, "AI_REQUEST_CANCELLED");
  }

  if (
    errorCode === "ECONNABORTED" ||
    errorCode === "ETIMEDOUT" ||
    lowerMsg.includes("timeout") ||
    lowerMsg.includes("timed out") ||
    lowerMsg.includes("deadline") ||
    lowerMsg.includes("504")
  ) {
    return new AppError(
      "AI provider request timed out. Please try again.",
      504,
      true,
      "AI_PROVIDER_TIMEOUT"
    );
  }

  if (classified.isQuotaExhausted) {
    return new AppError(
      "AI quota temporarily exhausted. Please try again later.",
      429,
      true,
      "AI_QUOTA_EXHAUSTED"
    );
  }

  if (classified.isRateLimit) {
    return new AppError(
      "AI provider rate limit exceeded. Please try again shortly.",
      429,
      true,
      "AI_RATE_LIMITED"
    );
  }

  if (
    lowerMsg.includes("empty ai response") ||
    lowerMsg.includes("empty response") ||
    lowerMsg.includes("failed to parse ai response") ||
    lowerMsg.includes("ai output validation failed") ||
    lowerMsg.includes("invalid embedding response") ||
    lowerMsg.includes("embedding dimension mismatch")
  ) {
    return new AppError(
      lowerMsg.includes("empty")
        ? "AI provider generated an empty response. Please try again."
        : "AI provider returned an invalid response. Please try again.",
      502,
      true,
      "AI_INVALID_RESPONSE"
    );
  }

  if (lowerMsg.includes("gemini_api_key") || lowerMsg.includes("not configured")) {
    return new AppError("AI provider is not configured.", 503, true, "AI_NOT_CONFIGURED");
  }

  if (classified.isServerError) {
    return new AppError(defaultUnavailableMessage, 503, true, "AI_PROVIDER_UNAVAILABLE");
  }

  return new AppError(defaultUnavailableMessage, 503, true, "AI_PROVIDER_UNAVAILABLE");
}
