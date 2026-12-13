const NON_RETRYABLE_STATUS_CODES = new Set([
  400,
  401,
  403,
  404,
  409,
  413,
  422,
  429,
  499,
  504,
]);

export function shouldRetryQuery(failureCount: number, error: unknown): boolean {
  if (failureCount >= 1) return false;
  if (error && typeof error === "object") {
    const err = error as {
      name?: unknown;
      code?: unknown;
      isAbort?: unknown;
      statusCode?: unknown;
      response?: { status?: unknown };
    };
    if (err.name === "AbortError" || err.code === "ERR_CANCELED" || err.isAbort === true) {
      return false;
    }
    const status =
      typeof err.response?.status === "number"
        ? err.response.status
        : typeof err.statusCode === "number"
        ? err.statusCode
        : undefined;
    if (status !== undefined && NON_RETRYABLE_STATUS_CODES.has(status)) {
      return false;
    }
  }
  return true;
}
