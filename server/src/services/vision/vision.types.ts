import { z } from "zod";

export const ALLOWED_VISION_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export type SupportedVisionMimeType = typeof ALLOWED_VISION_MIME_TYPES[number];

/**
 * Server-validated and sanitized image input contract.
 * Directly compatible with ProcessedImage produced by upload sanitization.
 */
export interface SanitizedImageInput {
  buffer: Buffer;
  mimeType: SupportedVisionMimeType;
  width: number;
  height: number;
  sizeBytes: number;
}

export type VisionCacheScope = "user" | "global";

export interface VisionTaskOptions {
  /** Maximum tokens model is allowed to generate (bounded) */
  maxOutputTokens?: number;
  /** Sampling temperature (0.0 to 1.0) */
  temperature?: number;
  /** Timeout in milliseconds before timing out */
  timeoutMs?: number;
  /** Approved vision model override */
  model?: string;
  /** Explicit cache scope ("user" requires authenticated userId; "global" only for public, context-free tasks) */
  cacheScope?: VisionCacheScope;
  /** Whether analysis result caching is enabled (defaults to true) */
  enableCache?: boolean;
  /** Cache time-to-live in seconds (defaults to 86400 / 24 hours) */
  cacheTtlSeconds?: number;
  /** Authenticated user ID for user isolation */
  userId?: string;
  /** Optional hash of user-specific context to prevent cross-state cache collisions */
  userContextHash?: string;
  /** Optional date for cache grouping */
  date?: string;
  /** Optional AbortSignal for caller-initiated cancellation */
  abortSignal?: AbortSignal;
}

/**
 * Strongly-typed vision task contract.
 * Specifies domain-specific instructions, prompt, and Zod output schema.
 */
export interface VisionTask<TOutput> {
  id: string;
  version: string;
  systemInstruction: string;
  userPrompt: string;
  schema: z.ZodType<TOutput>;
  /** Explicit cache scope ("user" requires authenticated userId; "global" only for public, context-free tasks) */
  cacheScope?: VisionCacheScope;
  options?: VisionTaskOptions;
}

export interface VisionProviderInstructions {
  systemInstruction: string;
  userPrompt: string;
  maxOutputTokens?: number;
  temperature?: number;
  timeoutMs?: number;
  model?: string;
  abortSignal?: AbortSignal;
}

export interface VisionProviderResult {
  rawText: string;
  modelName: string;
  finishReason?: string;
  safetyRatings?: unknown;
}

export interface VisionAnalysisMetadata {
  taskId: string;
  taskVersion: string;
  modelName: string;
  cacheScope?: VisionCacheScope;
  cached: boolean;
  latencyMs: number;
  imageHash: string;
  imageDimensions: {
    width: number;
    height: number;
  };
  mimeType: string;
  sizeBytes: number;
}

export interface VisionAnalysisResult<TOutput> {
  data: TOutput;
  metadata: VisionAnalysisMetadata;
}
