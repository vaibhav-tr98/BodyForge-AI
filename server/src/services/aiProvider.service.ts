import { WorkoutGeneratorContext, GeneratedWorkoutDTO } from "../types/workoutGenerator.types";
import { buildWorkoutGeneratorPrompt } from "./prompts/workoutGenerator.prompt";
import { ProgressAnalysisContext, ProgressAnalysisDTO } from "../types/progressAnalysis.types";
import { buildProgressAnalysisPrompt } from "./prompts/progressAnalysis.prompt";
import { NutritionAnalysisContext, NutritionAnalysisDTO } from "../types/nutritionAnalysis.types";
import { buildNutritionAnalysisPrompt } from "./prompts/nutritionAnalysis.prompt";
import { WorkoutAnalysisContext, WorkoutAnalysisDTO } from "../types/workoutAnalysis.types";
import { buildWorkoutAnalysisPrompt } from "./prompts/workoutAnalysis.prompt";
import { ReadinessAnalysisContext, ReadinessAnalysisDTO } from "../types/readinessAnalysis.types";
import { buildReadinessAnalysisPrompt } from "./prompts/readinessAnalysis.prompt";
import { DailySummaryContext, DailySummaryDTO } from "../types/dailySummary.types";
import { buildDailySummaryPrompt } from "./prompts/dailySummary.prompt";
import { CoachingContext, CoachingResponseDTO } from "../types/aiCoaching.types";
import { buildAICoachingPrompt } from "./prompts/aiCoaching.prompt";
import { FoodExtractionResultDTO } from "../types/foodExtraction.types";
import { buildFoodExtractionPrompt } from "./prompts/foodExtraction.prompt";
import { z, ZodType } from "zod";
import { env } from "../config/env";
import { AppError } from "../errors/AppError";
import logger from "../utils/logger";
import { hashContext } from "../utils/hashContext";
import { EXPECTED_EMBEDDING_DIMENSIONS } from "../models/KnowledgeChunk";
import {
  GeminiErrorClassification,
  classifyGeminiError,
  normalizeGeminiError,
} from "../utils/geminiError";

export { GeminiErrorClassification, classifyGeminiError, normalizeGeminiError };

export interface AIRequestOptions {
  abortSignal?: AbortSignal;
  timeoutMs?: number;
}

export const DEFAULT_AI_TIMEOUT_MS = 30_000;
export const DEFAULT_AI_STREAM_TIMEOUT_MS = 45_000;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function parseAIResponse(text: string): any {
  if (!text || text.trim() === "") {
    logger.error("AI returned an empty or whitespace-only response");
    throw new Error("Empty AI response");
  }

  let cleaned = text.trim();
  if (cleaned.startsWith("```")) {
    const lines = cleaned.split("\n");
    if (lines[0].startsWith("```")) lines.shift();
    if (lines[lines.length - 1].trim().startsWith("```")) lines.pop();
    cleaned = lines.join("\n").trim();
  }

  try {
    return JSON.parse(cleaned);
  } catch (error: any) {
    logger.error("Failed to parse AI response as JSON", {
      error: error.message,
      rawSnippet: text.substring(0, 100),
    });
    throw new Error("Failed to parse AI response as JSON.");
  }
}

function createRetryAbortError(abortSignal: AbortSignal): AppError {
  const reason = abortSignal.reason;
  if (reason instanceof AppError) {
    return reason;
  }
  const message =
    reason instanceof Error
      ? reason.message || "Operation cancelled via AbortSignal."
      : typeof reason === "string" && reason.trim()
      ? reason
      : "Operation cancelled via AbortSignal.";
  return new AppError(message, 499, true, "AI_REQUEST_CANCELLED");
}

function sleepWithAbort(delayMs: number, abortSignal?: AbortSignal): Promise<void> {
  if (!abortSignal) {
    return new Promise(resolve => setTimeout(resolve, delayMs));
  }

  if (abortSignal.aborted) {
    return Promise.reject(createRetryAbortError(abortSignal));
  }

  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      abortSignal.removeEventListener("abort", onAbort);
      reject(createRetryAbortError(abortSignal));
    };

    const timer = setTimeout(() => {
      abortSignal.removeEventListener("abort", onAbort);
      resolve();
    }, delayMs);

    abortSignal.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Executes a Gemini API call with exponential backoff for rate limits and server errors.
 * Honors an optional AbortSignal and request deadline to prevent retries after cancellation
 * or beyond the caller's remaining timeout budget.
 */
export async function withGeminiRetry<T>(
  operation: string,
  fn: () => Promise<T>,
  maxAttempts: number = 3,
  abortSignal?: AbortSignal,
  deadlineAt?: number
): Promise<T> {
  let attempt = 1;
  while (true) {
    if (abortSignal?.aborted) {
      throw createRetryAbortError(abortSignal);
    }

    if (deadlineAt !== undefined && Date.now() >= deadlineAt) {
      throw new AppError(
        "AI provider request timed out.",
        504,
        true,
        "AI_PROVIDER_TIMEOUT"
      );
    }

    try {
      return await fn();
    } catch (error: unknown) {
      if (abortSignal?.aborted) {
        if (error instanceof AppError && (error.statusCode === 504 || error.statusCode === 499)) {
          throw error;
        }
        throw createRetryAbortError(abortSignal);
      }

      const classified = classifyGeminiError(error);

      if (!classified.isRetryable || attempt >= maxAttempts) {
        throw error;
      }

      const retryDelay = classified.retryAfterMs ?? (5000 * Math.pow(2, attempt - 1));

      if (deadlineAt !== undefined) {
        const remainingMs = deadlineAt - Date.now();
        if (remainingMs <= 0 || retryDelay >= remainingMs) {
          logger.warn("Skipping Gemini retry because retry delay exceeds remaining request deadline", {
            operation,
            attempt,
            retryDelay,
            remainingMs,
          });
          if (error instanceof AppError && error.statusCode === 504) {
            throw error;
          }
          throw error;
        }
      }

      logger.warn(`Gemini API error - Retrying`, {
        operation,
        attempt,
        maxAttempts,
        errorClassification: classified,
        retryDelay,
        errorMessage: error instanceof Error ? error.message : String(error)
      });

      await sleepWithAbort(retryDelay, abortSignal);
      attempt++;
    }
  }
}

async function runWithTimeoutAndAbort<T>(
  timeoutMs: number,
  callerSignal: AbortSignal | undefined,
  executeFn: (signal: AbortSignal) => Promise<T>,
  deadlineAt?: number
): Promise<T> {
  if (callerSignal?.aborted) {
    throw createRetryAbortError(callerSignal);
  }

  const effectiveTimeoutMs =
    deadlineAt !== undefined
      ? Math.max(1, Math.min(timeoutMs, deadlineAt - Date.now()))
      : timeoutMs;

  if (deadlineAt !== undefined && deadlineAt <= Date.now()) {
    throw new AppError(
      `AI provider operation timed out after ${timeoutMs}ms.`,
      504,
      true,
      "AI_PROVIDER_TIMEOUT"
    );
  }

  const attemptController = new AbortController();
  let timedOut = false;
  let timer: NodeJS.Timeout | null = null;
  let onCallerAbort: (() => void) | null = null;
  let onAttemptAbort: (() => void) | null = null;

  if (callerSignal) {
    onCallerAbort = () => {
      attemptController.abort(callerSignal.reason);
    };
    if (callerSignal.aborted) {
      attemptController.abort(callerSignal.reason);
    } else {
      callerSignal.addEventListener("abort", onCallerAbort, { once: true });
    }
  }

  const abortPromise = new Promise<never>((_, reject) => {
    onAttemptAbort = () => {
      reject(
        timedOut
          ? new AppError(
              `AI provider operation timed out after ${timeoutMs}ms.`,
              504,
              true,
              "AI_PROVIDER_TIMEOUT"
            )
          : createRetryAbortError(attemptController.signal)
      );
    };

    if (attemptController.signal.aborted) {
      onAttemptAbort();
    } else {
      attemptController.signal.addEventListener("abort", onAttemptAbort, { once: true });
    }
  });

  timer = setTimeout(() => {
    timedOut = true;
    attemptController.abort(
      new AppError(
        `AI provider operation timed out after ${timeoutMs}ms.`,
        504,
        true,
        "AI_PROVIDER_TIMEOUT"
      )
    );
  }, effectiveTimeoutMs);
  if (typeof timer.unref === "function") {
    timer.unref();
  }

  const execPromise = executeFn(attemptController.signal);
  execPromise.catch(() => {});

  try {
    return await Promise.race([execPromise, abortPromise]);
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
}

// ---------------------------------------------------------------------------
// Single-Flight Request Coalescing
// ---------------------------------------------------------------------------

const inFlightRequests = new Map<string, Promise<any>>();

export function getInFlightRequestCount(): number {
  return inFlightRequests.size;
}

export function withSingleFlight<T>(key: string, fn: () => Promise<T>): Promise<T> {
  if (inFlightRequests.has(key)) {
    logger.info(`Single-flight coalescing Gemini request`, { key });
    return inFlightRequests.get(key) as Promise<T>;
  }

  const promise = fn().finally(() => {
    inFlightRequests.delete(key);
  });

  inFlightRequests.set(key, promise);
  return promise;
}

// ---------------------------------------------------------------------------
// AIProvider
// ---------------------------------------------------------------------------

interface StructuredGeminiTaskConfig<T> {
  operation: string;
  systemInstruction: string;
  userPrompt: string;
  responseSchema: Record<string, unknown>;
  zodSchema: ZodType<T>;
  singleFlightKey?: string;
  options?: AIRequestOptions;
}

async function executeStructuredGeminiTask<T>(
  task: StructuredGeminiTaskConfig<T>
): Promise<T> {
  const timeoutMs = task.options?.timeoutMs ?? DEFAULT_AI_TIMEOUT_MS;
  const callerSignal = task.options?.abortSignal;
  const deadlineAt = Date.now() + timeoutMs;

  const runTask = async (): Promise<T> => {
    try {
      return await withGeminiRetry(
        task.operation,
        async () => {
          if (!env.geminiApiKey) {
            throw new Error("AI provider not configured: GEMINI_API_KEY is missing");
          }

          return await runWithTimeoutAndAbort(
            timeoutMs,
            callerSignal,
            async (attemptSignal) => {
              const { GoogleGenAI } = await eval('import("@google/genai")');
              if (attemptSignal.aborted) {
                throw createRetryAbortError(attemptSignal);
              }
              const ai = new GoogleGenAI({ apiKey: env.geminiApiKey });
              const response = await ai.models.generateContent({
                model: env.aiModel,
                contents: task.userPrompt,
                config: {
                  systemInstruction: task.systemInstruction,
                  responseMimeType: "application/json",
                  responseSchema: task.responseSchema,
                  abortSignal: attemptSignal,
                },
              });

              if (attemptSignal.aborted) {
                throw createRetryAbortError(attemptSignal);
              }

              if (!response.text) {
                throw new Error("AI returned an empty response.");
              }

              const parsedResponse = parseAIResponse(response.text);
              const validationResult = task.zodSchema.safeParse(parsedResponse);
              if (!validationResult.success) {
                throw new Error("AI output validation failed.");
              }

              return validationResult.data;
            },
            deadlineAt
          );
        },
        3,
        callerSignal,
        deadlineAt
      );
    } catch (error: any) {
      const classified = classifyGeminiError(error);
      logger.error("Gemini generateContent failed", {
        operation: task.operation,
        isQuotaExhausted: classified.isQuotaExhausted,
        errorName: error instanceof Error ? error.name : "Unknown",
        errorMessage: error instanceof Error ? error.message : String(error),
      });
      throw error;
    }
  };

  if (task.singleFlightKey) {
    return withSingleFlight(task.singleFlightKey, runTask);
  }
  return runTask();
}

const STANDARD_ANALYSIS_RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    summary: { type: "STRING" },
    positives: { type: "ARRAY", items: { type: "STRING" } },
    attention: { type: "ARRAY", items: { type: "STRING" } },
    nextAction: { type: "STRING" },
  },
  required: ["summary", "positives", "attention", "nextAction"],
};

const STANDARD_ANALYSIS_ZOD_SCHEMA = z.object({
  summary: z.string(),
  positives: z.array(z.string()),
  attention: z.array(z.string()),
  nextAction: z.string(),
});

export const AIProvider = {
  async generateWorkoutPlan(
    userId: string,
    context: WorkoutGeneratorContext,
    options?: AIRequestOptions
  ): Promise<GeneratedWorkoutDTO> {
    const { systemInstruction, userPrompt } = buildWorkoutGeneratorPrompt(context);
    return executeStructuredGeminiTask<GeneratedWorkoutDTO>({
      operation: "generateWorkoutPlan",
      singleFlightKey: `${userId}-generateWorkoutPlan-${hashContext(context)}`,
      systemInstruction,
      userPrompt,
      options,
      responseSchema: {
        type: "OBJECT",
        properties: {
          name: { type: "STRING" },
          description: { type: "STRING" },
          exercises: {
            type: "ARRAY",
            items: {
              type: "OBJECT",
              properties: {
                name: { type: "STRING" },
                sets: { type: "INTEGER" },
                reps: { type: "INTEGER" },
              },
              required: ["name", "sets", "reps"],
            },
          },
        },
        required: ["name", "description", "exercises"],
      },
      zodSchema: z.object({
        name: z.string(),
        description: z.string(),
        exercises: z.array(
          z.object({
            name: z.string(),
            sets: z.number().int().min(1),
            reps: z.number().int().min(1),
          })
        ),
      }),
    });
  },

  async generateStructuredAnalysis(
    userId: string,
    context: ProgressAnalysisContext,
    options?: AIRequestOptions
  ): Promise<ProgressAnalysisDTO> {
    const { systemInstruction, userPrompt } = buildProgressAnalysisPrompt(context);
    return executeStructuredGeminiTask<ProgressAnalysisDTO>({
      operation: "generateStructuredAnalysis",
      singleFlightKey: `${userId}-generateStructuredAnalysis-${hashContext(context)}`,
      systemInstruction,
      userPrompt,
      options,
      responseSchema: STANDARD_ANALYSIS_RESPONSE_SCHEMA,
      zodSchema: STANDARD_ANALYSIS_ZOD_SCHEMA,
    });
  },

  async generateNutritionAnalysis(
    userId: string,
    context: NutritionAnalysisContext,
    options?: AIRequestOptions
  ): Promise<NutritionAnalysisDTO> {
    const { systemInstruction, userPrompt } = buildNutritionAnalysisPrompt(context);
    return executeStructuredGeminiTask<NutritionAnalysisDTO>({
      operation: "generateNutritionAnalysis",
      singleFlightKey: `${userId}-generateNutritionAnalysis-${hashContext(context)}`,
      systemInstruction,
      userPrompt,
      options,
      responseSchema: STANDARD_ANALYSIS_RESPONSE_SCHEMA,
      zodSchema: STANDARD_ANALYSIS_ZOD_SCHEMA,
    });
  },

  async generateWorkoutAnalysis(
    userId: string,
    context: WorkoutAnalysisContext,
    options?: AIRequestOptions
  ): Promise<WorkoutAnalysisDTO> {
    const { systemInstruction, userPrompt } = buildWorkoutAnalysisPrompt(context);
    return executeStructuredGeminiTask<WorkoutAnalysisDTO>({
      operation: "generateWorkoutAnalysis",
      singleFlightKey: `${userId}-generateWorkoutAnalysis-${hashContext(context)}`,
      systemInstruction,
      userPrompt,
      options,
      responseSchema: STANDARD_ANALYSIS_RESPONSE_SCHEMA,
      zodSchema: STANDARD_ANALYSIS_ZOD_SCHEMA,
    });
  },

  async generateReadinessAnalysis(
    userId: string,
    context: ReadinessAnalysisContext,
    options?: AIRequestOptions
  ): Promise<ReadinessAnalysisDTO> {
    const { systemInstruction, userPrompt } = buildReadinessAnalysisPrompt(context);
    return executeStructuredGeminiTask<ReadinessAnalysisDTO>({
      operation: "generateReadinessAnalysis",
      singleFlightKey: `${userId}-generateReadinessAnalysis-${hashContext(context)}`,
      systemInstruction,
      userPrompt,
      options,
      responseSchema: STANDARD_ANALYSIS_RESPONSE_SCHEMA,
      zodSchema: STANDARD_ANALYSIS_ZOD_SCHEMA,
    });
  },

  async generateDailySummary(
    userId: string,
    context: DailySummaryContext,
    options?: AIRequestOptions
  ): Promise<DailySummaryDTO> {
    const { systemInstruction, userPrompt } = buildDailySummaryPrompt(context);
    return executeStructuredGeminiTask<DailySummaryDTO>({
      operation: "generateDailySummary",
      singleFlightKey: `${userId}-generateDailySummary-${hashContext(context)}`,
      systemInstruction,
      userPrompt,
      options,
      responseSchema: {
        type: "OBJECT",
        properties: {
          summary: { type: "STRING" },
          topPositive: { type: "STRING" },
          mainAttention: { type: "STRING" },
          nextAction: { type: "STRING" },
        },
        required: ["summary", "topPositive", "mainAttention", "nextAction"],
      },
      zodSchema: z.object({
        summary: z.string(),
        topPositive: z.string(),
        mainAttention: z.string(),
        nextAction: z.string(),
      }),
    });
  },

  async generateCoaching(
    userId: string,
    context: CoachingContext,
    options?: AIRequestOptions
  ): Promise<CoachingResponseDTO> {
    const { systemInstruction, userPrompt } = buildAICoachingPrompt(context);
    return executeStructuredGeminiTask<CoachingResponseDTO>({
      operation: "generateCoaching",
      singleFlightKey: `${userId}-generateCoaching-${hashContext(context)}`,
      systemInstruction,
      userPrompt,
      options,
      responseSchema: {
        type: "OBJECT",
        properties: {
          summary: { type: "STRING" },
          primaryAction: { type: "STRING" },
          trainingGuidance: {
            type: "OBJECT",
            properties: {
              status: { type: "STRING", enum: ["ready", "light", "rest"] },
              recommendation: { type: "STRING" },
            },
            required: ["status", "recommendation"],
          },
          nutritionGuidance: {
            type: "OBJECT",
            properties: {
              status: { type: "STRING", enum: ["on_track", "needs_attention"] },
              recommendation: { type: "STRING" },
            },
            required: ["status", "recommendation"],
          },
          progressInsight: {
            type: "OBJECT",
            properties: {
              observation: { type: "STRING" },
            },
            required: ["observation"],
          },
        },
        required: ["summary", "primaryAction", "trainingGuidance", "nutritionGuidance", "progressInsight"],
      },
      zodSchema: z.object({
        summary: z.string(),
        primaryAction: z.string(),
        trainingGuidance: z.object({
          status: z.enum(["ready", "light", "rest"]),
          recommendation: z.string(),
        }),
        nutritionGuidance: z.object({
          status: z.enum(["on_track", "needs_attention"]),
          recommendation: z.string(),
        }),
        progressInsight: z.object({
          observation: z.string(),
        }),
      }),
    });
  },

  async extractFoodFromText(
    text: string,
    options?: AIRequestOptions
  ): Promise<FoodExtractionResultDTO> {
    // This is user-triggered and unique; DO NOT use AIAnalysisCache or withSingleFlight.
    const { systemInstruction, userPrompt } = buildFoodExtractionPrompt(text);
    return executeStructuredGeminiTask<FoodExtractionResultDTO>({
      operation: "extractFoodFromText",
      systemInstruction,
      userPrompt,
      options,
      responseSchema: {
        type: "OBJECT",
        properties: {
          items: {
            type: "ARRAY",
            items: {
              type: "OBJECT",
              properties: {
                foodText: { type: "STRING" },
                quantity: { type: "NUMBER" },
                unit: { type: "STRING" },
              },
              required: ["foodText", "quantity", "unit"],
            },
          },
        },
        required: ["items"],
      },
      zodSchema: z.object({
        items: z.array(
          z.object({
            foodText: z.string(),
            quantity: z.number(),
            unit: z.string(),
          })
        ),
      }),
    });
  },

  async generateConversationalCoaching(
    userId: string,
    history: Array<{ role: "user" | "model"; parts: Array<{ text: string }> }>,
    systemInstruction: string,
    options?: AIRequestOptions
  ): Promise<{ text: string; tokenCount?: number; finishReason?: string }> {
    const timeoutMs = options?.timeoutMs ?? DEFAULT_AI_TIMEOUT_MS;
    const callerSignal = options?.abortSignal;
    const deadlineAt = Date.now() + timeoutMs;

    return await withGeminiRetry(
      "generateConversationalCoaching",
      async () => {
        if (!env.geminiApiKey) {
          throw new Error("AI provider not configured: GEMINI_API_KEY is missing");
        }

        return await runWithTimeoutAndAbort(
          timeoutMs,
          callerSignal,
          async (attemptSignal) => {
            const { GoogleGenAI } = await eval('import("@google/genai")');
            if (attemptSignal.aborted) {
              throw createRetryAbortError(attemptSignal);
            }
            const ai = new GoogleGenAI({ apiKey: env.geminiApiKey });
            const model = env.aiModel;

            const response = await ai.models.generateContent({
              model,
              contents: history,
              config: {
                systemInstruction,
                temperature: 0.7,
                abortSignal: attemptSignal,
              },
            });

            if (attemptSignal.aborted) {
              throw createRetryAbortError(attemptSignal);
            }

            if (!response.text || response.text.trim() === "") {
              throw new Error("AI returned an empty response.");
            }

            const finishReason = response.candidates?.[0]?.finishReason;
            const tokenCount = response.usageMetadata?.totalTokenCount;

            return {
              text: response.text.trim(),
              tokenCount,
              finishReason,
            };
          },
          deadlineAt
        );
      },
      3,
      callerSignal,
      deadlineAt
    );
  },

  async streamConversationalCoaching(
    userId: string,
    history: Array<{ role: "user" | "model"; parts: Array<{ text: string }> }>,
    systemInstruction: string,
    onChunk: (chunk: string) => Promise<void> | void,
    abortSignal?: AbortSignal,
    timeoutMs: number = DEFAULT_AI_STREAM_TIMEOUT_MS
  ): Promise<{ text: string; finishReason?: string }> {
    if (!env.geminiApiKey) {
      throw new Error("AI provider not configured: GEMINI_API_KEY is missing");
    }

    // Streaming sends partial chunks directly to the SSE socket, so never retry mid-stream.
    return await runWithTimeoutAndAbort(timeoutMs, abortSignal, async (attemptSignal) => {
      const { GoogleGenAI } = await eval('import("@google/genai")');
      if (attemptSignal.aborted) {
        throw createRetryAbortError(attemptSignal);
      }
      const ai = new GoogleGenAI({ apiKey: env.geminiApiKey });
      const model = env.aiModel;

      const stream = await ai.models.generateContentStream({
        model,
        contents: history,
        config: {
          systemInstruction,
          temperature: 0.7,
          abortSignal: attemptSignal,
        },
      });

      let fullText = "";
      let finishReason: string | undefined;

      for await (const chunk of stream) {
        if (attemptSignal.aborted) {
          throw createRetryAbortError(attemptSignal);
        }
        const chunkText = chunk.text || "";
        if (chunkText) {
          fullText += chunkText;
          await onChunk(chunkText);
        }
        if (chunk.candidates?.[0]?.finishReason) {
          finishReason = chunk.candidates[0].finishReason;
        }
      }

      if (!fullText || fullText.trim() === "") {
        throw new Error("AI returned an empty response.");
      }

      return {
        text: fullText.trim(),
        finishReason,
      };
    });
  },

  async generateEmbedding(
    text: string,
    abortSignal?: AbortSignal,
    timeoutMs?: number
  ): Promise<number[]> {
    const embeddings = await this.generateEmbeddings([text], abortSignal, timeoutMs);
    if (!embeddings || embeddings.length === 0) {
      throw new Error("Failed to generate embedding");
    }
    return embeddings[0];
  },

  async generateEmbeddings(
    texts: string[],
    abortSignal?: AbortSignal,
    timeoutMs: number = DEFAULT_AI_TIMEOUT_MS
  ): Promise<number[][]> {
    if (!texts || texts.length === 0) return [];
    if (abortSignal?.aborted) {
      throw createRetryAbortError(abortSignal);
    }

    const deadlineAt = Date.now() + timeoutMs;

    return await withGeminiRetry(
      "generateEmbeddings",
      async () => {
        if (abortSignal?.aborted) {
          throw createRetryAbortError(abortSignal);
        }
        if (!env.geminiApiKey) {
          throw new Error("AI provider not configured: GEMINI_API_KEY is missing");
        }

        return await runWithTimeoutAndAbort(
          timeoutMs,
          abortSignal,
          async (attemptSignal) => {
            const { GoogleGenAI } = await eval('import("@google/genai")');
            if (attemptSignal.aborted) {
              throw createRetryAbortError(attemptSignal);
            }
            const ai = new GoogleGenAI({ apiKey: env.geminiApiKey });
            const model = env.embeddingModel || "text-embedding-004";

            const batchSize = 16;
            const allEmbeddings: number[][] = [];

            for (let i = 0; i < texts.length; i += batchSize) {
              if (attemptSignal.aborted) {
                throw createRetryAbortError(attemptSignal);
              }
              const batch = texts.slice(i, i + batchSize);
              const response = await ai.models.embedContent({
                model,
                contents: batch,
                config: {
                  abortSignal: attemptSignal,
                },
              });

              const batchVectors: number[][] = [];
              if (response.embeddings && Array.isArray(response.embeddings)) {
                for (const item of response.embeddings) {
                  if (item.values) {
                    batchVectors.push(item.values);
                  }
                }
              } else if (response.embedding && response.embedding.values) {
                batchVectors.push(response.embedding.values);
              } else {
                throw new Error("Invalid embedding response structure from Gemini API");
              }

              for (const vec of batchVectors) {
                if (
                  !Array.isArray(vec) ||
                  vec.length !== EXPECTED_EMBEDDING_DIMENSIONS ||
                  !vec.every(Number.isFinite)
                ) {
                  throw new Error(
                    `Embedding dimension mismatch: expected ${EXPECTED_EMBEDDING_DIMENSIONS} finite floats, received ${vec ? vec.length : "invalid"}`
                  );
                }
                allEmbeddings.push(vec);
              }
            }

            return allEmbeddings;
          },
          deadlineAt
        );
      },
      3,
      abortSignal,
      deadlineAt
    );
  }
};
