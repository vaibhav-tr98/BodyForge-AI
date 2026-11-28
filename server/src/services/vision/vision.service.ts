import { z } from "zod";
import { ALLOWED_AI_VISION_MODELS } from "../../config/env";
import logger from "../../utils/logger";
import { hashContext } from "../../utils/hashContext";
import { withSingleFlight } from "../aiProvider.service";
import { aiAnalysisCacheRepository } from "../../repositories/aiAnalysisCache.repository";
import {
  hashImageBuffer,
  validateSanitizedImage,
} from "../../utils/vision/imagePayload.util";
import { cleanJsonString } from "./vision.schemas";
import { IVisionProvider } from "./visionProvider.interface";
import { geminiVisionProvider } from "./geminiVision.provider";
import {
  SanitizedImageInput,
  VisionAnalysisResult,
  VisionCacheScope,
  VisionTask,
} from "./vision.types";
import {
  VisionCancelledError,
  VisionOutputValidationError,
  VisionTaskError,
} from "./vision.errors";
import { ProcessedImage } from "../../middleware/upload.middleware";

interface InMemoryCacheEntry {
  data: unknown;
  modelName: string;
  expiresAt: number;
}

interface VisionFlightEntry {
  baseKey: string;
  effectiveKey: string;
  controller: AbortController;
  waiters: number;
}

const IN_MEMORY_CACHE_MAX_SIZE = 200;
const inMemoryVisionCache = new Map<string, InMemoryCacheEntry>();
const visionFlightControllers = new Map<string, VisionFlightEntry>();
let visionFlightSequence = 0;

export function getActiveVisionFlightCount(): number {
  return visionFlightControllers.size;
}

const RESERVED_USER_IDS = new Set([
  "global",
  "public",
  "anonymous",
  "guest",
  "null",
  "undefined",
]);

function pruneInMemoryCache(): void {
  const now = Date.now();
  for (const [key, entry] of inMemoryVisionCache.entries()) {
    if (entry.expiresAt <= now) {
      inMemoryVisionCache.delete(key);
    }
  }
  while (inMemoryVisionCache.size > IN_MEMORY_CACHE_MAX_SIZE) {
    const oldestKey = inMemoryVisionCache.keys().next().value;
    if (oldestKey) {
      inMemoryVisionCache.delete(oldestKey);
    } else {
      break;
    }
  }
}

export function clearInMemoryVisionCache(): void {
  inMemoryVisionCache.clear();
}

function readGlobalInMemoryCache(
  scope: VisionCacheScope,
  cacheKey: string
): InMemoryCacheEntry | null {
  if (scope !== "global") {
    throw new VisionTaskError(
      "In-memory vision cache is strictly restricted to global context-free tasks."
    );
  }
  const entry = inMemoryVisionCache.get(cacheKey);
  if (!entry) {
    return null;
  }
  if (entry.expiresAt <= Date.now()) {
    inMemoryVisionCache.delete(cacheKey);
    return null;
  }
  return entry;
}

function writeGlobalInMemoryCache(
  scope: VisionCacheScope,
  cacheKey: string,
  data: unknown,
  modelName: string,
  ttlSeconds: number
): void {
  if (scope !== "global") {
    throw new VisionTaskError(
      "In-memory vision cache cannot store user-scoped vision analysis."
    );
  }
  pruneInMemoryCache();
  inMemoryVisionCache.set(cacheKey, {
    data,
    modelName,
    expiresAt: Date.now() + ttlSeconds * 1000,
  });
}

function validateAuthenticatedUserId(rawUserId: unknown): string {
  if (typeof rawUserId !== "string") {
    throw new VisionTaskError(
      "User-scoped vision tasks require a valid authenticated 'userId'."
    );
  }
  const trimmed = rawUserId.trim();
  if (
    !trimmed ||
    !/^[a-zA-Z0-9_-]+$/.test(trimmed) ||
    RESERVED_USER_IDS.has(trimmed.toLowerCase())
  ) {
    throw new VisionTaskError(
      "User-scoped vision tasks require a valid authenticated 'userId'."
    );
  }
  return trimmed;
}

function serializeSchemaSignature(schema: unknown): unknown {
  try {
    const toJsonSchema = (z as unknown as {
      toJSONSchema?: (s: unknown, opts?: { unrepresentable?: string }) => unknown;
    }).toJSONSchema;
    if (typeof toJsonSchema === "function") {
      return toJsonSchema(schema, { unrepresentable: "any" });
    }
  } catch {
    // Fallback for custom or mock schema objects without full Zod AST metadata
  }
  return { fallback: "non-serializable-schema" };
}

async function executeSingleFlightWithCancellation<T>(
  flightKey: string,
  callerSignal: AbortSignal | undefined,
  fn: (flightSignal: AbortSignal) => Promise<T>
): Promise<T> {
  if (callerSignal?.aborted) {
    throw new VisionCancelledError("Vision analysis request was cancelled.");
  }

  let entry = visionFlightControllers.get(flightKey);
  if (entry && entry.controller.signal.aborted) {
    entry = undefined;
  }

  if (!entry) {
    visionFlightSequence += 1;
    entry = {
      baseKey: flightKey,
      effectiveKey: `${flightKey}#${visionFlightSequence}`,
      controller: new AbortController(),
      waiters: 0,
    };
    visionFlightControllers.set(flightKey, entry);
  }

  const currentEntry = entry;
  currentEntry.waiters += 1;

  let waiterFinished = false;
  const releaseWaiter = (cancelled: boolean) => {
    if (waiterFinished) {
      return;
    }
    waiterFinished = true;
    currentEntry.waiters = Math.max(0, currentEntry.waiters - 1);
    if (cancelled && currentEntry.waiters === 0) {
      currentEntry.controller.abort();
      if (visionFlightControllers.get(flightKey) === currentEntry) {
        visionFlightControllers.delete(flightKey);
      }
    }
  };

  // Key withSingleFlight by currentEntry.effectiveKey so an immediate retry after
  // final-waiter cancellation can never coalesce onto a still-unwinding aborted promise.
  const sharedPromise = withSingleFlight(currentEntry.effectiveKey, async () => {
    try {
      return await fn(currentEntry.controller.signal);
    } finally {
      if (visionFlightControllers.get(flightKey) === currentEntry) {
        visionFlightControllers.delete(flightKey);
      }
    }
  });

  if (!callerSignal) {
    try {
      return await sharedPromise;
    } finally {
      releaseWaiter(false);
    }
  }

  // Prevent unhandled rejection when caller aborts before sharedPromise settles.
  sharedPromise.catch(() => {});

  let onAbort: (() => void) | null = null;
  const callerAbortPromise = new Promise<never>((_, reject) => {
    onAbort = () => {
      releaseWaiter(true);
      reject(new VisionCancelledError("Vision analysis request was cancelled."));
    };

    if (callerSignal.aborted) {
      onAbort();
    } else {
      callerSignal.addEventListener("abort", onAbort, { once: true });
    }
  });

  try {
    return await Promise.race([sharedPromise, callerAbortPromise]);
  } finally {
    if (onAbort) {
      callerSignal.removeEventListener("abort", onAbort);
    }
    releaseWaiter(false);
  }
}

/**
 * Reusable, provider-independent VisionService.
 * Orchestrates image validation, explicit tenant/global cache isolation,
 * single-flight deduplication, cancellation propagation, multimodal model
 * inference, and strict Zod output schema enforcement.
 */
export class VisionService {
  private readonly provider: IVisionProvider;

  constructor(provider: IVisionProvider = geminiVisionProvider) {
    this.provider = provider;
  }

  /**
   * Analyzes an authenticated, sanitized image using the designated vision task.
   *
   * @param image Server-sanitized image buffer or ProcessedImage
   * @param task Typed task defining system instructions, prompt, scope, and expected Zod schema
   * @returns Normalized analysis result and execution metadata
   */
  async analyze<TOutput>(
    image: SanitizedImageInput | ProcessedImage,
    task: VisionTask<TOutput>
  ): Promise<VisionAnalysisResult<TOutput>> {
    const callerSignal = task?.options?.abortSignal;
    if (callerSignal?.aborted) {
      throw new VisionCancelledError("Vision analysis request was cancelled.");
    }

    // 1. Validate image payload (defense-in-depth signature, MIME, size, dimensions)
    const validatedImage = validateSanitizedImage(image);

    // 2. Validate vision task configuration
    if (!task || typeof task !== "object") {
      throw new VisionTaskError("Vision task configuration is required.");
    }
    if (!task.id || typeof task.id !== "string" || task.id.trim() === "") {
      throw new VisionTaskError("Vision task must have a non-empty 'id'.");
    }
    if (!task.version || typeof task.version !== "string" || task.version.trim() === "") {
      throw new VisionTaskError("Vision task must have a valid 'version'.");
    }
    if (
      !task.systemInstruction ||
      typeof task.systemInstruction !== "string" ||
      task.systemInstruction.trim() === ""
    ) {
      throw new VisionTaskError("Vision task must have a 'systemInstruction'.");
    }
    if (!task.userPrompt || typeof task.userPrompt !== "string" || task.userPrompt.trim() === "") {
      throw new VisionTaskError("Vision task must have a 'userPrompt'.");
    }
    if (!task.schema || typeof task.schema.safeParse !== "function") {
      throw new VisionTaskError(
        "Vision task must define a valid Zod schema with safeParse()."
      );
    }

    if (task.options?.timeoutMs !== undefined) {
      if (
        typeof task.options.timeoutMs !== "number" ||
        !Number.isFinite(task.options.timeoutMs) ||
        task.options.timeoutMs <= 0
      ) {
        throw new VisionTaskError("Vision task 'options.timeoutMs' must be a positive finite number.");
      }
    }

    if (task.options?.cacheTtlSeconds !== undefined) {
      if (
        typeof task.options.cacheTtlSeconds !== "number" ||
        !Number.isFinite(task.options.cacheTtlSeconds) ||
        task.options.cacheTtlSeconds <= 0
      ) {
        throw new VisionTaskError(
          "Vision task 'options.cacheTtlSeconds' must be a positive finite number."
        );
      }
    }

    // 3. Enforce server-controlled model selection
    let effectiveModel = this.provider.defaultModel;
    if (task.options?.model !== undefined) {
      if (typeof task.options.model !== "string" || task.options.model.trim() === "") {
        throw new VisionTaskError(
          "Vision task 'options.model' must be a non-empty string when specified."
        );
      }
      const trimmedModel = task.options.model.trim();
      const allowedModels =
        this.provider.allowedModels ??
        Array.from(new Set([this.provider.defaultModel, ...ALLOWED_AI_VISION_MODELS]));
      if (!allowedModels.includes(trimmedModel)) {
        throw new VisionTaskError(
          `Unsupported vision model override "${trimmedModel}". Allowed models: ${allowedModels.join(", ")}.`
        );
      }
      effectiveModel = trimmedModel;
    }

    // 4. Enforce explicit cache-scope contract (fail closed: never infer "global" when userId is missing)
    const taskScope = task.cacheScope;
    const optionScope = task.options?.cacheScope;
    if (taskScope !== undefined && optionScope !== undefined && taskScope !== optionScope) {
      throw new VisionTaskError(
        `Conflicting cacheScope values: task specifies "${taskScope}" while options specifies "${optionScope}".`
      );
    }

    const effectiveScope: VisionCacheScope = taskScope ?? optionScope ?? "user";
    if (effectiveScope !== "user" && effectiveScope !== "global") {
      throw new VisionTaskError(
        `Invalid vision cacheScope "${String(effectiveScope)}". Must be "user" or "global".`
      );
    }

    const rawUserContextHash = task.options?.userContextHash;
    const normalizedUserContextHash =
      typeof rawUserContextHash === "string" && rawUserContextHash.trim() !== ""
        ? rawUserContextHash.trim()
        : undefined;
    const rawDate = task.options?.date;
    const cacheDate = typeof rawDate === "string" ? rawDate.trim() : "";

    let normalizedUserId: string | undefined;
    if (effectiveScope === "user") {
      normalizedUserId = validateAuthenticatedUserId(task.options?.userId);
    } else if (
      task.options?.userId !== undefined ||
      normalizedUserContextHash !== undefined ||
      cacheDate !== ""
    ) {
      throw new VisionTaskError(
        "Global cache scope is allowed only for explicitly public, context-free tasks without userId, userContextHash, or date."
      );
    }

    // 5. Compute deterministic image hash, inference identity digest, and scoped single-flight key
    const imageHash = hashImageBuffer(validatedImage.buffer);
    const isCacheEnabled = task.options?.enableCache !== false;
    const ttlSeconds = task.options?.cacheTtlSeconds ?? 86400; // 24 hours default
    const schemaSignature = serializeSchemaSignature(task.schema);

    const inputHash = hashContext({
      imageHash,
      taskId: task.id.trim(),
      taskVersion: task.version.trim(),
      schemaSignature,
      systemInstruction: task.systemInstruction,
      userPrompt: task.userPrompt,
      modelId: effectiveModel,
      cacheScope: effectiveScope,
      userContextHash:
        effectiveScope === "user" ? (normalizedUserContextHash ?? null) : null,
    });

    const scopeKey =
      effectiveScope === "user"
        ? `user:${normalizedUserId}:${cacheDate}`
        : "global";
    const singleFlightKey = `vision:${scopeKey}:${inputHash}`;

    // 6. Single-flight request coalescing with cancellation propagation
    return executeSingleFlightWithCancellation(
      singleFlightKey,
      callerSignal,
      async (flightSignal) => {
        if (flightSignal.aborted) {
          throw new VisionCancelledError("Vision analysis request was cancelled.");
        }

        // 7. Cache lookup (strictly tenant-isolated; in-memory cache restricted to global scope)
        if (isCacheEnabled) {
          if (effectiveScope === "user") {
            try {
              const cachedEntry = await aiAnalysisCacheRepository.findValid({
                userId: normalizedUserId!,
                date: cacheDate,
                type: "vision",
                inputHash,
              });

              if (flightSignal.aborted) {
                throw new VisionCancelledError("Vision analysis request was cancelled.");
              }

              if (cachedEntry) {
                const validationResult = task.schema.safeParse(cachedEntry.result);
                if (validationResult.success) {
                  logger.info("Vision analysis cache hit (database)", {
                    taskId: task.id,
                    userId: normalizedUserId,
                    model: effectiveModel,
                    cacheScope: effectiveScope,
                  });
                  return {
                    data: validationResult.data,
                    metadata: {
                      taskId: task.id,
                      taskVersion: task.version,
                      modelName: cachedEntry.modelName || effectiveModel,
                      cacheScope: effectiveScope,
                      cached: true,
                      latencyMs: 0,
                      imageHash,
                      imageDimensions: {
                        width: validatedImage.width,
                        height: validatedImage.height,
                      },
                      mimeType: validatedImage.mimeType,
                      sizeBytes: validatedImage.sizeBytes,
                    },
                  };
                }
              }
            } catch (cacheLookupErr) {
              if (cacheLookupErr instanceof VisionCancelledError) {
                throw cacheLookupErr;
              }
              logger.warn("AIAnalysisCache lookup failed; proceeding with live inference", {
                taskId: task.id,
                error:
                  cacheLookupErr instanceof Error
                    ? cacheLookupErr.message
                    : String(cacheLookupErr),
              });
            }
          } else {
            const memEntry = readGlobalInMemoryCache(effectiveScope, inputHash);
            if (memEntry) {
              const validationResult = task.schema.safeParse(memEntry.data);
              if (validationResult.success) {
                logger.info("Vision analysis cache hit (in-memory)", {
                  taskId: task.id,
                  model: effectiveModel,
                  cacheScope: effectiveScope,
                });
                return {
                  data: validationResult.data,
                  metadata: {
                    taskId: task.id,
                    taskVersion: task.version,
                    modelName: memEntry.modelName,
                    cacheScope: effectiveScope,
                    cached: true,
                    latencyMs: 0,
                    imageHash,
                    imageDimensions: {
                      width: validatedImage.width,
                      height: validatedImage.height,
                    },
                    mimeType: validatedImage.mimeType,
                    sizeBytes: validatedImage.sizeBytes,
                  },
                };
              }
            }
          }
        }

        if (flightSignal.aborted) {
          throw new VisionCancelledError("Vision analysis request was cancelled.");
        }

        // 8. Live Multimodal Inference
        const startTime = Date.now();
        const providerResult = await this.provider.analyzeImage(validatedImage, {
          systemInstruction: task.systemInstruction,
          userPrompt: task.userPrompt,
          maxOutputTokens: task.options?.maxOutputTokens,
          temperature: task.options?.temperature,
          timeoutMs: task.options?.timeoutMs,
          model: task.options?.model !== undefined ? effectiveModel : undefined,
          abortSignal: flightSignal,
        });

        const latencyMs = Date.now() - startTime;

        // 9. Parse and validate structured output
        const cleanedText = cleanJsonString(providerResult.rawText);
        let parsedOutput: unknown;

        try {
          parsedOutput = JSON.parse(cleanedText);
        } catch (parseErr: unknown) {
          logger.warn("Vision model response is not valid JSON", {
            taskId: task.id,
            modelName: providerResult.modelName,
            error: parseErr instanceof Error ? parseErr.message : String(parseErr),
          });
          throw new VisionOutputValidationError(
            "Failed to parse vision model response as valid JSON."
          );
        }

        const validation = task.schema.safeParse(parsedOutput);
        if (!validation.success) {
          logger.warn("Vision model output failed task schema validation", {
            taskId: task.id,
            modelName: providerResult.modelName,
            issues: validation.error.issues,
          });
          throw new VisionOutputValidationError(
            "Vision model output does not conform to the expected task schema.",
            validation.error.format()
          );
        }

        // 10. Cache Validated Result (NEVER stores raw image bytes; in-memory restricted to global)
        if (isCacheEnabled && !flightSignal.aborted) {
          if (effectiveScope === "user") {
            const expiresAt = new Date(Date.now() + ttlSeconds * 1000);
            try {
              await aiAnalysisCacheRepository.save({
                userId: normalizedUserId!,
                date: cacheDate,
                type: "vision",
                inputHash,
                result: validation.data,
                model: providerResult.modelName,
                expiresAt,
              });
            } catch (cacheSaveErr) {
              // Cache persistence failure must not fail the request or leak to in-memory cache
              logger.warn("Failed to persist vision analysis to AIAnalysisCache", {
                taskId: task.id,
                error:
                  cacheSaveErr instanceof Error
                    ? cacheSaveErr.message
                    : String(cacheSaveErr),
              });
            }
          } else {
            writeGlobalInMemoryCache(
              effectiveScope,
              inputHash,
              validation.data,
              providerResult.modelName,
              ttlSeconds
            );
          }
        }

        // 11. Return Normalized Analysis Result
        return {
          data: validation.data,
          metadata: {
            taskId: task.id,
            taskVersion: task.version,
            modelName: providerResult.modelName,
            cacheScope: effectiveScope,
            cached: false,
            latencyMs,
            imageHash,
            imageDimensions: {
              width: validatedImage.width,
              height: validatedImage.height,
            },
            mimeType: validatedImage.mimeType,
            sizeBytes: validatedImage.sizeBytes,
          },
        };
      }
    );
  }
}

export const visionService = new VisionService();
