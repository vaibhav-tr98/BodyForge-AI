import dotenv from "dotenv";

const isJestRuntime =
  process.env.JEST_WORKER_ID !== undefined &&
  process.env.JEST_WORKER_ID.trim() !== "";

if (!isJestRuntime) {
  dotenv.config();
}

type RequiredEnvKey = "MONGO_URI" | "JWT_SECRET" | "CLIENT_URL" | "GEMINI_API_KEY";

export type LogLevel = "debug" | "info" | "warn" | "error";
export type NodeEnv = "development" | "production" | "staging" | "test";

export const DEFAULT_AI_VISION_MODEL = "gemini-3.6-flash";
export const ALLOWED_AI_VISION_MODELS = [
  "gemini-3.6-flash",
  "gemini-3.8-flash",
  "gemini-3.5-flash-lite",
] as const;
export type AllowedAiVisionModel = (typeof ALLOWED_AI_VISION_MODELS)[number];

export interface AppEnv {
  port: number;
  mongoUri: string;
  jwtSecret: string;
  clientUrl: string;
  logLevel: LogLevel;
  geminiApiKey: string;
  aiModel: string;
  aiVisionModel: AllowedAiVisionModel;
  embeddingModel: string;
  nodeEnv: NodeEnv;
  rateLimitApiMax: number;
  rateLimitAuthMax: number;
  rateLimitAnalyticsMax: number;
  rateLimitConversationMax: number;
  vercelPreviewOriginPattern: string;
  cloudinaryCloudName: string;
  cloudinaryApiKey: string;
  cloudinaryApiSecret: string;
  maxInputPixels: number;
  maxConcurrentUploads: number;
}

const MIN_PRODUCTION_JWT_SECRET_LENGTH = 32;

const PLACEHOLDER_CREDENTIAL_PATTERNS: readonly RegExp[] = [
  /^your[_-]/i,
  /^replace[_-]?me/i,
  /^placeholder/i,
  /^changeme/i,
  /^fallback[_-]?secret$/i,
  /^test-dummy-/i,
  /^test-(jwt|gemini|mongo|api)/i,
  /^dummy[_-]/i,
  /^example[_-]?secret$/i,
  /<[^>]+>/,
];

const isPlaceholderCredential = (value: string): boolean => {
  const trimmed = value.trim();
  return PLACEHOLDER_CREDENTIAL_PATTERNS.some((pattern) => pattern.test(trimmed));
};

const validateCredential = (
  key: RequiredEnvKey,
  value: string,
  nodeEnv: NodeEnv
): void => {
  const strictEnv = nodeEnv === "production" || nodeEnv === "staging";

  if (key === "MONGO_URI" && nodeEnv !== "test") {
    if (!/^mongodb(\+srv)?:\/\//i.test(value)) {
      throw new Error("Configuration error for MONGO_URI: must be a valid MongoDB URI");
    }
  }

  if (!strictEnv) {
    return;
  }

  if (isPlaceholderCredential(value)) {
    throw new Error(
      `Configuration error for ${key}: placeholder or insecure credential value is not permitted in ${nodeEnv}`
    );
  }

  if (key === "JWT_SECRET" && value.length < MIN_PRODUCTION_JWT_SECRET_LENGTH) {
    throw new Error(
      `Configuration error for JWT_SECRET: must be at least ${MIN_PRODUCTION_JWT_SECRET_LENGTH} characters in ${nodeEnv}`
    );
  }
};

const isLoopbackOrLocalHostname = (hostname: string): boolean => {
  const normalized = hostname.toLowerCase();
  return (
    normalized === "localhost" ||
    normalized.endsWith(".localhost") ||
    normalized === "0.0.0.0" ||
    normalized === "[::]" ||
    normalized === "[::1]" ||
    /^127(?:\.\d{1,3}){3}$/.test(normalized) ||
    /^\[::ffff:7f[0-9a-f]{2}:[0-9a-f]{1,4}\]$/i.test(normalized)
  );
};

const validateAndNormalizeClientUrl = (value: string, nodeEnv: NodeEnv): string => {
  const strictEnv = nodeEnv === "production" || nodeEnv === "staging";
  if (!strictEnv) {
    return value.replace(/\/+$/, "");
  }

  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(
      `Configuration error for CLIENT_URL: must be a valid HTTPS URL in ${nodeEnv}`
    );
  }

  if (parsed.protocol !== "https:") {
    throw new Error(
      `Configuration error for CLIENT_URL: must use HTTPS protocol in ${nodeEnv}`
    );
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!hostname) {
    throw new Error(
      `Configuration error for CLIENT_URL: must include a valid hostname in ${nodeEnv}`
    );
  }

  if (isLoopbackOrLocalHostname(hostname)) {
    throw new Error(
      `Configuration error for CLIENT_URL: localhost or loopback origin is not permitted in ${nodeEnv}`
    );
  }

  const authorityMatch = value.match(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/([^/?#]*)/);
  const rawAuthority = authorityMatch ? authorityMatch[1] : "";
  if (parsed.username !== "" || parsed.password !== "" || rawAuthority.includes("@")) {
    throw new Error(
      `Configuration error for CLIENT_URL: must not contain credentials in ${nodeEnv}`
    );
  }

  if (parsed.pathname !== "/") {
    throw new Error(
      `Configuration error for CLIENT_URL: must be an origin without a path in ${nodeEnv}`
    );
  }

  if (parsed.search !== "" || value.includes("?")) {
    throw new Error(
      `Configuration error for CLIENT_URL: must not contain a query string in ${nodeEnv}`
    );
  }

  if (parsed.hash !== "" || value.includes("#")) {
    throw new Error(
      `Configuration error for CLIENT_URL: must not contain a fragment in ${nodeEnv}`
    );
  }

  return parsed.origin;
};

const getRequiredEnv = (key: RequiredEnvKey, nodeEnv: NodeEnv): string => {
  const value = process.env[key];

  if (!value || !value.trim()) {
    if (nodeEnv === "test") {
      return `test-dummy-${key}`;
    }
    throw new Error(`Missing required environment variable: ${key}`);
  }

  const trimmed = value.trim();
  validateCredential(key, trimmed, nodeEnv);
  if (key === "CLIENT_URL") {
    return validateAndNormalizeClientUrl(trimmed, nodeEnv);
  }
  return trimmed;
};

const getOptionalEnv = (key: string, defaultValue: string): string => {
  const value = process.env[key];
  if (!value || !value.trim()) {
    return defaultValue;
  }
  return value.trim();
};

const parsePort = (value: string | undefined): number => {
  if (!value || !value.trim()) {
    return 5000;
  }

  const parsed = Number(value.trim());

  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
    throw new Error("PORT must be a valid integer between 1 and 65535");
  }

  return parsed;
};

const parseInteger = (value: string | undefined, defaultValue: number): number => {
  if (!value || !value.trim()) {
    return defaultValue;
  }
  const parsed = Number(value.trim());
  return Number.isInteger(parsed) ? parsed : defaultValue;
};

const parseBoundedInteger = (
  value: string | undefined,
  defaultValue: number,
  min: number,
  max: number
): number => {
  if (!value || !value.trim()) {
    return defaultValue;
  }
  const parsed = Number(value.trim());
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    return defaultValue;
  }
  return parsed;
};

const parseLogLevel = (value: string | undefined): LogLevel => {
  if (!value) {
    return "info";
  }

  const normalized = value.trim().toLowerCase();

  if (
    normalized === "debug" ||
    normalized === "info" ||
    normalized === "warn" ||
    normalized === "error"
  ) {
    return normalized;
  }

  return "info";
};

const parseNodeEnv = (value: string | undefined): NodeEnv => {
  if (!value) return "production";
  const normalized = value.trim().toLowerCase();
  if (
    normalized === "production" ||
    normalized === "staging" ||
    normalized === "test" ||
    normalized === "development"
  ) {
    return normalized as NodeEnv;
  }
  return "production";
};

export const parseAiVisionModel = (value: string | undefined): AllowedAiVisionModel => {
  if (!value || !value.trim()) {
    return DEFAULT_AI_VISION_MODEL;
  }

  const normalized = value.trim();
  if ((ALLOWED_AI_VISION_MODELS as readonly string[]).includes(normalized)) {
    return normalized as AllowedAiVisionModel;
  }

  throw new Error(
    `Invalid AI_VISION_MODEL "${normalized}". Allowed models: ${ALLOWED_AI_VISION_MODELS.join(", ")}`
  );
};

const resolvedNodeEnv = parseNodeEnv(process.env.NODE_ENV);

export const env: AppEnv = {
  port: parsePort(process.env.PORT),
  mongoUri: getRequiredEnv("MONGO_URI", resolvedNodeEnv),
  jwtSecret: getRequiredEnv("JWT_SECRET", resolvedNodeEnv),
  clientUrl: getRequiredEnv("CLIENT_URL", resolvedNodeEnv),
  logLevel: parseLogLevel(process.env.LOG_LEVEL),
  geminiApiKey: getRequiredEnv("GEMINI_API_KEY", resolvedNodeEnv),
  aiModel: getOptionalEnv("AI_MODEL", "gemini-3.6-flash"),
  aiVisionModel: parseAiVisionModel(process.env.AI_VISION_MODEL),
  embeddingModel: getOptionalEnv("EMBEDDING_MODEL", "text-embedding-004"),
  nodeEnv: resolvedNodeEnv,
  rateLimitApiMax: parseBoundedInteger(process.env.RATE_LIMIT_API_MAX, 3000, 1, 100_000),
  rateLimitAuthMax: parseBoundedInteger(process.env.RATE_LIMIT_AUTH_MAX, 20, 1, 1_000),
  rateLimitAnalyticsMax: parseBoundedInteger(process.env.RATE_LIMIT_ANALYTICS_MAX, 30, 1, 1_000),
  rateLimitConversationMax: parseBoundedInteger(process.env.RATE_LIMIT_CONVERSATION_MAX, 20, 1, 1_000),
  vercelPreviewOriginPattern: getOptionalEnv("VERCEL_PREVIEW_ORIGIN_PATTERN", "^https:\\/\\/body-forge-[a-zA-Z0-9-]+-vaibhav-tripathi-s-projects\\.vercel\\.app$"),
  cloudinaryCloudName: getOptionalEnv("CLOUDINARY_CLOUD_NAME", resolvedNodeEnv === "test" ? "test-cloud" : ""),
  cloudinaryApiKey: getOptionalEnv("CLOUDINARY_API_KEY", resolvedNodeEnv === "test" ? "test-api-key" : ""),
  cloudinaryApiSecret: getOptionalEnv("CLOUDINARY_API_SECRET", resolvedNodeEnv === "test" ? "test-api-secret" : ""),
  maxInputPixels: parseBoundedInteger(process.env.MAX_INPUT_PIXELS, 25_000_000, 1_000_000, 100_000_000),
  maxConcurrentUploads: parseBoundedInteger(process.env.MAX_CONCURRENT_UPLOADS, 2, 1, 10),
};
