import dotenv from "dotenv";

dotenv.config();

type RequiredEnvKey = "MONGO_URI" | "JWT_SECRET" | "CLIENT_URL" | "GEMINI_API_KEY";

export type LogLevel = "debug" | "info" | "warn" | "error";
export type NodeEnv = "development" | "production" | "staging" | "test";

export const DEFAULT_AI_VISION_MODEL = "gemini-3.6-flash";
export const ALLOWED_AI_VISION_MODELS = [
  "gemini-3.6-flash",
  "gemini-3.8-flash",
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
  vercelPreviewOriginPattern: string;
  cloudinaryCloudName: string;
  cloudinaryApiKey: string;
  cloudinaryApiSecret: string;
  maxInputPixels: number;
  maxConcurrentUploads: number;
}

const getRequiredEnv = (key: RequiredEnvKey): string => {
  const value = process.env[key];

  if (!value || !value.trim()) {
    if (process.env.NODE_ENV === "test") {
      return `test-dummy-${key}`;
    }
    throw new Error(`Missing required environment variable: ${key}`);
  }

  return value.trim();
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

export const env: AppEnv = {
  port: parsePort(process.env.PORT),
  mongoUri: getRequiredEnv("MONGO_URI"),
  jwtSecret: getRequiredEnv("JWT_SECRET"),
  clientUrl: getRequiredEnv("CLIENT_URL"),
  logLevel: parseLogLevel(process.env.LOG_LEVEL),
  geminiApiKey: getRequiredEnv("GEMINI_API_KEY"),
  aiModel: getOptionalEnv("AI_MODEL", "gemini-3.6-flash"),
  aiVisionModel: parseAiVisionModel(process.env.AI_VISION_MODEL),
  embeddingModel: getOptionalEnv("EMBEDDING_MODEL", "text-embedding-004"),
  nodeEnv: parseNodeEnv(process.env.NODE_ENV),
  rateLimitApiMax: parseInteger(process.env.RATE_LIMIT_API_MAX, 100),
  rateLimitAuthMax: parseInteger(process.env.RATE_LIMIT_AUTH_MAX, 20),
  rateLimitAnalyticsMax: parseInteger(process.env.RATE_LIMIT_ANALYTICS_MAX, 30),
  vercelPreviewOriginPattern: getOptionalEnv("VERCEL_PREVIEW_ORIGIN_PATTERN", "^https:\\/\\/body-forge-[a-zA-Z0-9-]+-vaibhav-tripathi-s-projects\\.vercel\\.app$"),
  cloudinaryCloudName: getOptionalEnv("CLOUDINARY_CLOUD_NAME", process.env.NODE_ENV === "test" ? "test-cloud" : ""),
  cloudinaryApiKey: getOptionalEnv("CLOUDINARY_API_KEY", process.env.NODE_ENV === "test" ? "test-api-key" : ""),
  cloudinaryApiSecret: getOptionalEnv("CLOUDINARY_API_SECRET", process.env.NODE_ENV === "test" ? "test-api-secret" : ""),
  maxInputPixels: parseBoundedInteger(process.env.MAX_INPUT_PIXELS, 25_000_000, 1_000_000, 100_000_000),
  maxConcurrentUploads: parseBoundedInteger(process.env.MAX_CONCURRENT_UPLOADS, 2, 1, 10),
};
