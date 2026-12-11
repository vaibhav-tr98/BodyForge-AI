const DEV_DEFAULT_API_URL = "http://localhost:5000";
const LOCALHOST_URL_PATTERN = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i;

/**
 * Resolves the backend API base URL safely across local dev and production builds.
 * In production builds, refuses missing values or accidental localhost targets.
 */
export function resolveApiBaseUrl(
  rawApiUrl: string | undefined,
  isProductionBuild: boolean
): string {
  const normalized = typeof rawApiUrl === "string" ? rawApiUrl.trim().replace(/\/+$/, "") : "";

  if (isProductionBuild) {
    if (!normalized) {
      throw new Error(
        "Configuration error: VITE_API_URL must be defined for production builds."
      );
    }
    if (LOCALHOST_URL_PATTERN.test(normalized)) {
      throw new Error(
        "Configuration error: VITE_API_URL cannot target localhost in production builds."
      );
    }
    return normalized;
  }

  return normalized || DEV_DEFAULT_API_URL;
}
