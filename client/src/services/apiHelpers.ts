import axios from "axios";

const IDEMPOTENT_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Raised when an HTTP 2xx response omits required canonical fields (for example,
 * a proxy HTML page or truncated JSON) so callers avoid infinite transient retries.
 */
export class MalformedSyncResponseError extends Error {
  readonly code = "MALFORMED_SERVER_RESPONSE";

  constructor(message: string) {
    super(message);
    this.name = "MalformedSyncResponseError";
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export interface RequestConfigLike {
  data?: unknown;
  headers?: {
    Authorization?: unknown;
    "Content-Type"?: unknown;
    delete?: (name: string) => void;
    set?: (name: string, value: string) => void;
    [key: string]: unknown;
  };
}

/**
 * Selects the pinned session token override when provided, falling back to the
 * current storage JWT for normal foreground requests.
 */
export function resolveAuthTokenForRequest(
  config: { authTokenOverride?: string } | undefined,
  storageToken: string | null
): string | null {
  return config?.authTokenOverride !== undefined
    ? config.authTokenOverride
    : storageToken;
}

/**
 * Determines whether a failed response should trigger the global 401 logout and
 * login redirect. Background sync requests opt out via skipUnauthorizedRedirect.
 */
export function shouldHandleGlobalUnauthorized(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as {
    response?: { status?: number };
    config?: { skipUnauthorizedRedirect?: boolean };
  };
  return (
    candidate.response?.status === 401 &&
    !candidate.config?.skipUnauthorizedRedirect
  );
}

/**
 * Applies Bearer authentication and removes manual/default Content-Type headers when sending
 * multipart FormData so the browser or native WebView generates the multipart boundary.
 */
export function applyAuthAndFormDataHeaders<T extends RequestConfigLike>(
  config: T,
  token: string | null
): T {
  if (token && config.headers) {
    if (typeof config.headers.set === "function") {
      config.headers.set("Authorization", `Bearer ${token}`);
    } else {
      config.headers.Authorization = `Bearer ${token}`;
    }
  }

  if (typeof FormData !== "undefined" && config.data instanceof FormData && config.headers) {
    if (typeof config.headers.delete === "function") {
      config.headers.delete("Content-Type");
    } else {
      delete config.headers["Content-Type"];
    }
  }

  return config;
}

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
    case 400:
      return "The request could not be completed. Please review your input and try again.";
    case 401:
      return "Your session has expired. Please sign in again.";
    case 403:
      return "You do not have permission to perform this action.";
    case 404:
      return "The requested resource was not found.";
    case 413:
      return "Uploaded payload is too large. Please choose a smaller file.";
    case 415:
      return "Unsupported file format. Please upload a JPEG, PNG, or WebP image.";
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
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        return "No internet connection detected. Please check your connection and try again.";
      }
      if (error.message === "Network Error" || error.code === "ERR_NETWORK") {
        return "Unable to connect to BodyForge AI server. Please check your connection or try again in a moment.";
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
