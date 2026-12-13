import axios from "axios";

const IDEMPOTENT_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Determines whether a timed-out HTTP request is safe to automatically retry
 * (e.g. Render cold start) without risking duplicate writes or duplicate AI usage.
 */
export function isSafeColdStartRetryableRequest(config?: {
  method?: string;
  headers?: Record<string, unknown>;
  _retry?: boolean;
}): boolean {
  if (!config || config._retry) return false;
  const method = typeof config.method === "string" ? config.method.trim().toUpperCase() : "GET";
  if (IDEMPOTENT_METHODS.has(method)) {
    return true;
  }
  const headers = config.headers;
  if (headers && typeof headers === "object") {
    for (const [k, v] of Object.entries(headers)) {
      if (k.toLowerCase() === "idempotency-key" && typeof v === "string" && v.trim().length > 0) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Determines whether a failed Axios error represents an aborted/timed-out request
 * with no server response that is safe to retry once on Render cold starts.
 */
export function shouldRetryColdStartError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  if (axios.isCancel(error)) return false;

  const errObj = error as {
    code?: unknown;
    message?: unknown;
    response?: unknown;
    config?: {
      method?: string;
      headers?: Record<string, unknown>;
      _retry?: boolean;
    };
  };

  if (errObj.code === "ERR_CANCELED") return false;
  if (errObj.response) return false;

  const isTimeoutError =
    errObj.code === "ECONNABORTED" &&
    typeof errObj.message === "string" &&
    errObj.message.toLowerCase().includes("timeout");

  return isTimeoutError && isSafeColdStartRetryableRequest(errObj.config);
}

function isLikelyHtmlPayload(text: string): boolean {
  const trimmed = text.trim().toLowerCase();
  return trimmed.startsWith("<!doctype") || trimmed.startsWith("<html") || trimmed.includes("<body");
}

function getFallbackStatusMessage(status: number): string | null {
  switch (status) {
    case 401:
      return "Your session has expired. Please sign in again.";
    case 403:
      return "You do not have permission to perform this action.";
    case 404:
      return "The requested resource was not found.";
    case 413:
      return "Uploaded payload is too large. Please choose a smaller file.";
    case 422:
      return "The submitted data could not be processed. Please review your input.";
    case 429:
      return "Too many requests. Please wait a moment and try again.";
    case 499:
      return "Request was cancelled.";
    case 502:
    case 503:
      return "Service is temporarily unavailable. Please try again shortly.";
    case 504:
      return "The server took too long to respond. Please try again.";
    default:
      if (status >= 500) {
        return "A server error occurred. Please try again shortly.";
      }
      return null;
  }
}

/**
 * Extracts a safe, human-readable error message from API, network, or HTTP responses
 * without leaking HTML error documents or raw technical axios internals.
 */
export function getSafeHttpStatusMessage(
  status: number,
  body?: unknown,
  fallbackMessage?: string
): string {
  if (body && typeof body === "object" && "message" in body) {
    const msg = (body as { message?: unknown }).message;
    if (typeof msg === "string" && msg.trim().length > 0 && !isLikelyHtmlPayload(msg)) {
      return msg.trim();
    }
  }

  if (typeof body === "string" && body.trim().length > 0 && !isLikelyHtmlPayload(body)) {
    return body.trim();
  }

  const mapped = getFallbackStatusMessage(status);
  if (mapped) return mapped;

  if (fallbackMessage && !/^request failed with status code \d+$/i.test(fallbackMessage.trim())) {
    return fallbackMessage;
  }

  return "An unexpected error occurred. Please try again.";
}

export function getErrorMessage(error: unknown): string {
  if (axios.isAxiosError(error)) {
    if (error.code === "ERR_CANCELED") {
      return "Request was cancelled.";
    }
    if (!error.response) {
      if (error.code === "ECONNABORTED" || (error.message && error.message.toLowerCase().includes("timeout"))) {
        return "Request timed out while waiting for the server. Please try again.";
      }
      if (error.message === "Network Error" || error.code === "ERR_NETWORK") {
        return "Unable to connect to BodyForge AI server. Please check your connection and try again.";
      }
      return "Unable to reach the server. Please try again.";
    }

    return getSafeHttpStatusMessage(
      error.response.status,
      error.response.data,
      error.message
    );
  }

  if (error instanceof Error) {
    if (error.name === "AbortError") {
      return "Request was cancelled.";
    }
    return error.message || "An unexpected error occurred.";
  }

  return "An unexpected error occurred.";
}
