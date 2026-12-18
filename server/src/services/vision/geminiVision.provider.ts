import {
  ALLOWED_AI_VISION_MODELS,
  AllowedAiVisionModel,
  env,
} from "../../config/env";
import logger from "../../utils/logger";
import { withGeminiRetry } from "../aiProvider.service";
import { bufferToInlineData } from "../../utils/vision/imagePayload.util";
import { IVisionProvider } from "./visionProvider.interface";
import {
  SanitizedImageInput,
  VisionProviderInstructions,
  VisionProviderResult,
} from "./vision.types";
import {
  VisionCancelledError,
  VisionError,
  VisionInternalError,
  VisionOutputValidationError,
  VisionSafetyBlockedError,
  VisionTaskError,
  VisionTimeoutError,
  normalizeProviderError,
} from "./vision.errors";

export const ALLOWED_GEMINI_VISION_MODELS = ALLOWED_AI_VISION_MODELS;
export type AllowedGeminiVisionModel = AllowedAiVisionModel;

/**
 * Google Gemini multimodal vision provider implementation.
 * Encapsulates communication with @google/genai, format conversion,
 * AbortSignal-backed timeout & cancellation propagation, retry handling,
 * and error normalization.
 */
export class GeminiVisionProvider implements IVisionProvider {
  readonly name = "gemini";
  readonly defaultModel: AllowedGeminiVisionModel;
  readonly allowedModels = ALLOWED_GEMINI_VISION_MODELS;

  constructor(defaultModel?: string) {
    const rawCandidate = defaultModel !== undefined ? defaultModel : env.aiVisionModel;
    const candidate = typeof rawCandidate === "string" ? rawCandidate.trim() : "";

    if (
      !ALLOWED_GEMINI_VISION_MODELS.includes(
        candidate as AllowedGeminiVisionModel
      )
    ) {
      throw new Error(
        `Invalid Gemini vision model configuration "${candidate}". Allowed models: ${ALLOWED_GEMINI_VISION_MODELS.join(", ")}`
      );
    }

    this.defaultModel = candidate as AllowedGeminiVisionModel;
  }

  /**
   * Resolves and bounds the requested model identifier against the server-controlled allowlist.
   * Rejects unsupported overrides instead of silently falling back.
   */
  private resolveModel(requestedModel?: string): AllowedGeminiVisionModel {
    if (requestedModel === undefined) {
      return this.defaultModel;
    }

    const normalized =
      typeof requestedModel === "string" ? requestedModel.trim() : "";
    if (
      !normalized ||
      !ALLOWED_GEMINI_VISION_MODELS.includes(
        normalized as AllowedGeminiVisionModel
      )
    ) {
      logger.warn("Rejected unsupported vision model override", {
        requestedModel: normalized || "(empty)",
        allowedModels: ALLOWED_GEMINI_VISION_MODELS,
      });
      throw new VisionTaskError(
        `Unsupported vision model override "${normalized || "(empty)"}". Allowed models: ${ALLOWED_GEMINI_VISION_MODELS.join(", ")}.`
      );
    }

    return normalized as AllowedGeminiVisionModel;
  }

  /**
   * Executes a multimodal vision analysis using @google/genai.
   */
  async analyzeImage(
    image: SanitizedImageInput,
    instructions: VisionProviderInstructions
  ): Promise<VisionProviderResult> {
    if (!env.geminiApiKey) {
      throw new VisionInternalError(
        "AI vision provider not configured: GEMINI_API_KEY is missing"
      );
    }

    const callerSignal = instructions.abortSignal;
    if (callerSignal?.aborted) {
      throw new VisionCancelledError("Vision provider request was cancelled.");
    }

    const modelName = this.resolveModel(instructions.model);
    const timeoutMs = instructions.timeoutMs ?? 30000;
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
      throw new VisionTaskError("Vision timeoutMs must be a positive finite number.");
    }
    const deadlineAt = Date.now() + timeoutMs;

    const maxTokens = Math.min(
      Math.max(instructions.maxOutputTokens ?? 2048, 64),
      4096
    );
    const temperature =
      typeof instructions.temperature === "number"
        ? Math.min(Math.max(instructions.temperature, 0), 1)
        : 0.1;

    try {
      return await withGeminiRetry(
        `geminiVisionAnalyze-${modelName}`,
        async () => {
          if (callerSignal?.aborted) {
            throw new VisionCancelledError("Vision provider request was cancelled.");
          }

          const remainingMs = deadlineAt - Date.now();
          if (remainingMs <= 0) {
            throw new VisionTimeoutError(
              `Vision provider operation timed out after ${timeoutMs}ms.`
            );
          }
          const attemptTimeoutMs = Math.max(1, Math.min(timeoutMs, remainingMs));

          const attemptController = new AbortController();
          let timedOut = false;
          let timer: NodeJS.Timeout | null = null;
          let onCallerAbort: (() => void) | null = null;
          let onAttemptAbort: (() => void) | null = null;

          if (callerSignal) {
            onCallerAbort = () => {
              attemptController.abort();
            };
            if (callerSignal.aborted) {
              attemptController.abort();
            } else {
              callerSignal.addEventListener("abort", onCallerAbort, { once: true });
            }
          }

          const abortPromise = new Promise<never>((_, reject) => {
            onAttemptAbort = () => {
              reject(
                timedOut
                  ? new VisionTimeoutError(
                      `Vision provider operation timed out after ${attemptTimeoutMs}ms.`
                    )
                  : new VisionCancelledError("Vision provider request was cancelled.")
              );
            };

            if (attemptController.signal.aborted) {
              onAttemptAbort();
            } else {
              attemptController.signal.addEventListener("abort", onAttemptAbort, {
                once: true,
              });
            }
          });

          timer = setTimeout(() => {
            timedOut = true;
            attemptController.abort();
          }, attemptTimeoutMs);
          if (typeof timer.unref === "function") {
            timer.unref();
          }

          const executionPromise = (async (): Promise<VisionProviderResult> => {
            const { GoogleGenAI } = await eval('import("@google/genai")');
            if (attemptController.signal.aborted) {
              throw timedOut
                ? new VisionTimeoutError(
                    `Vision provider operation timed out after ${attemptTimeoutMs}ms.`
                  )
                : new VisionCancelledError("Vision provider request was cancelled.");
            }

            const ai = new GoogleGenAI({ apiKey: env.geminiApiKey });

            const inlineImage = bufferToInlineData(image);
            const contents = [
              {
                inlineData: {
                  mimeType: inlineImage.mimeType,
                  data: inlineImage.data,
                },
              },
              {
                text: instructions.userPrompt,
              },
            ];

            // @google/genai@2.18.0 forwards config.abortSignal to the underlying fetch()
            // request and per-attempt signal, aborting client HTTP I/O on timeout/cancellation.
            const response = await ai.models.generateContent({
              model: modelName,
              contents,
              config: {
                systemInstruction: instructions.systemInstruction,
                responseMimeType: "application/json",
                maxOutputTokens: maxTokens,
                temperature,
                abortSignal: attemptController.signal,
              },
            });

            if (attemptController.signal.aborted) {
              throw timedOut
                ? new VisionTimeoutError(
                    `Vision provider operation timed out after ${attemptTimeoutMs}ms.`
                  )
                : new VisionCancelledError("Vision provider request was cancelled.");
            }

            // 1. Check safety filters
            const candidate = response.candidates?.[0];
            const finishReason = candidate?.finishReason;
            if (finishReason === "SAFETY" || finishReason === "BLOCKLIST") {
              logger.warn("Gemini vision analysis blocked by safety filters", {
                finishReason,
                modelName,
              });
              throw new VisionSafetyBlockedError(
                "Image analysis was blocked due to safety or content restrictions.",
                candidate?.safetyRatings
              );
            }

            // 2. Validate non-empty response
            const rawText = response.text;
            if (!rawText || rawText.trim() === "") {
              logger.warn("Gemini vision model returned an empty response", {
                modelName,
                finishReason,
              });
              throw new VisionOutputValidationError(
                "Vision provider returned an empty response."
              );
            }

            return {
              rawText,
              modelName,
              finishReason,
              safetyRatings: candidate?.safetyRatings,
            };
          })();

          // Prevent unhandled rejection if abortPromise settles first while mock/network rejects later.
          executionPromise.catch(() => {});

          try {
            return await Promise.race([executionPromise, abortPromise]);
          } finally {
            if (timer) {
              clearTimeout(timer);
              timer = null;
            }
            if (onAttemptAbort) {
              attemptController.signal.removeEventListener("abort", onAttemptAbort);
            }
            if (callerSignal && onCallerAbort) {
              callerSignal.removeEventListener("abort", onCallerAbort);
            }
          }
        },
        3,
        callerSignal,
        deadlineAt
      );
    } catch (error: unknown) {
      if (error instanceof VisionError) {
        throw error;
      }
      if (callerSignal?.aborted) {
        throw new VisionCancelledError("Vision provider request was cancelled.");
      }
      logger.warn("Gemini vision analysis failed", {
        modelName,
        errorMessage: error instanceof Error ? error.message : String(error),
      });
      throw normalizeProviderError(error);
    }
  }
}

export const geminiVisionProvider = new GeminiVisionProvider();
