import sharp from "sharp";
import { z } from "zod";
import {
  VisionService,
  clearInMemoryVisionCache,
  getActiveVisionFlightCount,
} from "../vision.service";
import { getInFlightRequestCount } from "../../aiProvider.service";
import { IVisionProvider } from "../visionProvider.interface";
import { ALLOWED_GEMINI_VISION_MODELS } from "../geminiVision.provider";
import { DIAGNOSTIC_VISION_TASK } from "../vision.prompts";
import {
  SanitizedImageInput,
  VisionProviderResult,
  VisionTask,
} from "../vision.types";
import {
  VisionCancelledError,
  VisionInputError,
  VisionOutputValidationError,
  VisionTaskError,
} from "../vision.errors";
import { aiAnalysisCacheRepository } from "../../../repositories/aiAnalysisCache.repository";
import { hashImageBuffer } from "../../../utils/vision/imagePayload.util";

jest.mock("../../../repositories/aiAnalysisCache.repository");

describe("VisionService Integration & Unit Tests", () => {
  let mockProvider: jest.Mocked<IVisionProvider>;
  let visionService: VisionService;
  let sampleBuffer: Buffer;
  let mockImage: SanitizedImageInput;

  const TestSchema = z.object({
    detectedItems: z.array(z.string()),
    score: z.number().min(0).max(100),
    status: z.enum(["verified", "rejected", "uncertain"]),
  });

  type TestOutput = z.infer<typeof TestSchema>;

  const validTask: VisionTask<TestOutput> = {
    id: "test-task",
    version: "1.0.0",
    cacheScope: "user",
    systemInstruction: "You are a test vision model.",
    userPrompt: "Analyze the test image and return JSON.",
    schema: TestSchema,
    options: {
      enableCache: true,
      cacheTtlSeconds: 3600,
      userId: "507f1f77bcf86cd799439011",
    },
  };

  const validProviderResponse: VisionProviderResult = {
    rawText: JSON.stringify({
      detectedItems: ["dumbbell", "mat"],
      score: 95,
      status: "verified",
    }),
    modelName: "gemini-3.6-flash",
    finishReason: "STOP",
  };

  beforeAll(async () => {
    sampleBuffer = await sharp({
      create: {
        width: 120,
        height: 80,
        channels: 3,
        background: { r: 60, g: 120, b: 180 },
      },
    })
      .jpeg()
      .toBuffer();

    mockImage = {
      buffer: sampleBuffer,
      mimeType: "image/jpeg",
      width: 1280,
      height: 720,
      sizeBytes: sampleBuffer.length,
    };
  });

  beforeEach(() => {
    jest.clearAllMocks();
    clearInMemoryVisionCache();
    mockProvider = {
      name: "mock-gemini",
      defaultModel: "gemini-3.6-flash",
      allowedModels: ALLOWED_GEMINI_VISION_MODELS,
      analyzeImage: jest.fn().mockResolvedValue(validProviderResponse),
    };
    visionService = new VisionService(mockProvider);
  });

  describe("Task Configuration & Model Allowlist Validation", () => {
    it("throws VisionTaskError when task is null or undefined", async () => {
      await expect(
        visionService.analyze(mockImage, null as any)
      ).rejects.toThrow(VisionTaskError);
    });

    it("throws VisionTaskError when task.id is empty or missing", async () => {
      await expect(
        visionService.analyze(mockImage, { ...validTask, id: "" })
      ).rejects.toThrow(VisionTaskError);
    });

    it("throws VisionTaskError when task.version is missing", async () => {
      await expect(
        visionService.analyze(mockImage, { ...validTask, version: "" })
      ).rejects.toThrow(VisionTaskError);
    });

    it("throws VisionTaskError when task.systemInstruction is missing", async () => {
      await expect(
        visionService.analyze(mockImage, { ...validTask, systemInstruction: "" })
      ).rejects.toThrow(VisionTaskError);
    });

    it("throws VisionTaskError when task.userPrompt is missing", async () => {
      await expect(
        visionService.analyze(mockImage, { ...validTask, userPrompt: "" })
      ).rejects.toThrow(VisionTaskError);
    });

    it("throws VisionTaskError when task.schema is invalid or missing safeParse", async () => {
      await expect(
        visionService.analyze(mockImage, { ...validTask, schema: {} as any })
      ).rejects.toThrow(VisionTaskError);
    });

    it("accepts allowlisted task-level model override (gemini-3.8-flash)", async () => {
      (aiAnalysisCacheRepository.findValid as jest.Mock).mockResolvedValue(null);
      mockProvider.analyzeImage.mockResolvedValueOnce({
        ...validProviderResponse,
        modelName: "gemini-3.8-flash",
      });

      const result = await visionService.analyze(mockImage, {
        ...validTask,
        options: {
          ...validTask.options,
          model: "gemini-3.8-flash",
        },
      });

      expect(result.metadata.modelName).toBe("gemini-3.8-flash");
      expect(mockProvider.analyzeImage).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ model: "gemini-3.8-flash" })
      );
    });

    it("rejects unsupported task-level model overrides with VisionTaskError", async () => {
      for (const badModel of ["gemini-1.5-flash", "unauthorized-model", "  "]) {
        await expect(
          visionService.analyze(mockImage, {
            ...validTask,
            options: {
              ...validTask.options,
              model: badModel,
            },
          })
        ).rejects.toThrow(VisionTaskError);
      }

      expect(aiAnalysisCacheRepository.findValid).not.toHaveBeenCalled();
      expect(mockProvider.analyzeImage).not.toHaveBeenCalled();
    });
  });

  describe("Image Trust Boundary", () => {
    it("rejects spoofed image buffer inside VisionService.analyze", async () => {
      const spoofedImage: SanitizedImageInput = {
        buffer: Buffer.from("not-a-real-jpeg-image"),
        mimeType: "image/jpeg",
        width: 500,
        height: 500,
        sizeBytes: 21,
      };

      await expect(visionService.analyze(spoofedImage, validTask)).rejects.toThrow(
        VisionInputError
      );
      expect(mockProvider.analyzeImage).not.toHaveBeenCalled();
    });
  });

  describe("Structured Output Parsing and Schema Validation", () => {
    it("successfully parses clean JSON and returns validated typed output", async () => {
      (aiAnalysisCacheRepository.findValid as jest.Mock).mockResolvedValue(null);

      const result = await visionService.analyze(mockImage, validTask);

      expect(result.data.detectedItems).toEqual(["dumbbell", "mat"]);
      expect(result.data.score).toBe(95);
      expect(result.data.status).toBe("verified");
      expect(result.metadata.cached).toBe(false);
      expect(result.metadata.cacheScope).toBe("user");
      expect(result.metadata.taskId).toBe("test-task");
      expect(result.metadata.modelName).toBe("gemini-3.6-flash");
      expect(result.metadata.imageHash).toBe(hashImageBuffer(sampleBuffer));
    });

    it("strips markdown code blocks (```json ... ```) and successfully parses JSON", async () => {
      (aiAnalysisCacheRepository.findValid as jest.Mock).mockResolvedValue(null);
      mockProvider.analyzeImage.mockResolvedValueOnce({
        rawText:
          "```json\n" +
          JSON.stringify({
            detectedItems: ["barbell"],
            score: 88,
            status: "verified",
          }) +
          "\n```",
        modelName: "gemini-3.6-flash",
      });

      const result = await visionService.analyze(mockImage, validTask);

      expect(result.data.detectedItems).toEqual(["barbell"]);
      expect(result.data.score).toBe(88);
    });

    it("throws VisionOutputValidationError when model output is not valid JSON", async () => {
      (aiAnalysisCacheRepository.findValid as jest.Mock).mockResolvedValue(null);
      mockProvider.analyzeImage.mockResolvedValueOnce({
        rawText: "I am unable to analyze this image in JSON format.",
        modelName: "gemini-3.6-flash",
      });

      await expect(visionService.analyze(mockImage, validTask)).rejects.toThrow(
        VisionOutputValidationError
      );
    });

    it("throws VisionOutputValidationError when output fails Zod schema constraints", async () => {
      (aiAnalysisCacheRepository.findValid as jest.Mock).mockResolvedValue(null);
      mockProvider.analyzeImage.mockResolvedValueOnce({
        rawText: JSON.stringify({
          detectedItems: ["barbell"],
          score: 150,
          status: "verified",
        }),
        modelName: "gemini-3.6-flash",
      });

      await expect(visionService.analyze(mockImage, validTask)).rejects.toThrow(
        VisionOutputValidationError
      );
    });
  });

  describe("Cache Scope, Tenant Isolation & Fallback Hardening", () => {
    it("enforces user isolation for identical image and task across different users", async () => {
      const userA = "507f1f77bcf86cd799439011";
      const userB = "507f1f77bcf86cd799439012";

      const perUserStore = new Map<string, unknown>();
      (aiAnalysisCacheRepository.findValid as jest.Mock).mockImplementation(
        async ({ userId, inputHash }) => {
          const hit = perUserStore.get(`${userId}:${inputHash}`);
          return hit ? { result: hit, modelName: "gemini-3.6-flash" } : null;
        }
      );
      (aiAnalysisCacheRepository.save as jest.Mock).mockImplementation(
        async ({ userId, inputHash, result }) => {
          perUserStore.set(`${userId}:${inputHash}`, result);
        }
      );

      mockProvider.analyzeImage
        .mockResolvedValueOnce({
          rawText: JSON.stringify({
            detectedItems: ["user-a-meal"],
            score: 90,
            status: "verified",
          }),
          modelName: "gemini-3.6-flash",
        })
        .mockResolvedValueOnce({
          rawText: JSON.stringify({
            detectedItems: ["user-b-meal"],
            score: 75,
            status: "uncertain",
          }),
          modelName: "gemini-3.6-flash",
        });

      const resA = await visionService.analyze(mockImage, {
        ...validTask,
        options: { ...validTask.options, userId: userA },
      });
      const resB = await visionService.analyze(mockImage, {
        ...validTask,
        options: { ...validTask.options, userId: userB },
      });

      expect(resA.data.detectedItems).toEqual(["user-a-meal"]);
      expect(resB.data.detectedItems).toEqual(["user-b-meal"]);
      expect(mockProvider.analyzeImage).toHaveBeenCalledTimes(2);
      expect(aiAnalysisCacheRepository.findValid).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({ userId: userA })
      );
      expect(aiAnalysisCacheRepository.findValid).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({ userId: userB })
      );
    });

    it("rejects user-scoped tasks without a valid userId and never infers global scope", async () => {
      // Explicit cacheScope: "user" without userId
      await expect(
        visionService.analyze(mockImage, {
          ...validTask,
          cacheScope: "user",
          options: { enableCache: true },
        })
      ).rejects.toThrow(VisionTaskError);

      // Omitted cacheScope without userId (must fail closed, never infer "global")
      const { cacheScope: _omitted, ...taskWithoutScope } = validTask;
      await expect(
        visionService.analyze(mockImage, {
          ...taskWithoutScope,
          options: { enableCache: true },
        })
      ).rejects.toThrow(VisionTaskError);

      // Empty/reserved userId strings
      for (const invalidUserId of ["", "   ", "global", "anonymous"]) {
        await expect(
          visionService.analyze(mockImage, {
            ...validTask,
            options: { ...validTask.options, userId: invalidUserId },
          })
        ).rejects.toThrow(VisionTaskError);
      }

      expect(aiAnalysisCacheRepository.findValid).not.toHaveBeenCalled();
      expect(mockProvider.analyzeImage).not.toHaveBeenCalled();
    });

    it("supports explicit global context-free tasks via in-memory cache without DB persistence", async () => {
      expect(DIAGNOSTIC_VISION_TASK.cacheScope).toBe("global");

      mockProvider.analyzeImage.mockResolvedValue({
        rawText: JSON.stringify({
          imageSummary: "Clear gym floor",
          detectedSubjects: ["dumbbell"],
          confidence: "high",
          qualityAssessment: { isClear: true, lighting: "good" },
        }),
        modelName: "gemini-3.6-flash",
      });

      const first = await visionService.analyze(mockImage, DIAGNOSTIC_VISION_TASK);
      const second = await visionService.analyze(mockImage, DIAGNOSTIC_VISION_TASK);

      expect(first.metadata.cached).toBe(false);
      expect(first.metadata.cacheScope).toBe("global");
      expect(second.metadata.cached).toBe(true);
      expect(second.metadata.cacheScope).toBe("global");
      expect(mockProvider.analyzeImage).toHaveBeenCalledTimes(1);
      expect(aiAnalysisCacheRepository.findValid).not.toHaveBeenCalled();
      expect(aiAnalysisCacheRepository.save).not.toHaveBeenCalled();
    });

    it("rejects global cacheScope when userId, userContextHash, or date is supplied", async () => {
      await expect(
        visionService.analyze(mockImage, {
          ...DIAGNOSTIC_VISION_TASK,
          options: {
            ...DIAGNOSTIC_VISION_TASK.options,
            userId: "507f1f77bcf86cd799439011",
          },
        })
      ).rejects.toThrow(VisionTaskError);

      await expect(
        visionService.analyze(mockImage, {
          ...DIAGNOSTIC_VISION_TASK,
          options: {
            ...DIAGNOSTIC_VISION_TASK.options,
            userContextHash: "user-goal-bulk",
          },
        })
      ).rejects.toThrow(VisionTaskError);

      await expect(
        visionService.analyze(mockImage, {
          ...DIAGNOSTIC_VISION_TASK,
          options: {
            ...DIAGNOSTIC_VISION_TASK.options,
            date: "2026-11-26",
          },
        })
      ).rejects.toThrow(VisionTaskError);

      expect(mockProvider.analyzeImage).not.toHaveBeenCalled();
    });

    it("rejects conflicting cacheScope between task and task.options", async () => {
      await expect(
        visionService.analyze(mockImage, {
          ...validTask,
          cacheScope: "user",
          options: {
            ...validTask.options,
            cacheScope: "global",
          },
        })
      ).rejects.toThrow(VisionTaskError);
    });

    it("produces distinct cache keys for different userContextHash values", async () => {
      (aiAnalysisCacheRepository.findValid as jest.Mock).mockResolvedValue(null);

      await visionService.analyze(mockImage, {
        ...validTask,
        options: { ...validTask.options, userContextHash: "goal-cut-v1" },
      });
      await visionService.analyze(mockImage, {
        ...validTask,
        options: { ...validTask.options, userContextHash: "goal-bulk-v1" },
      });

      expect(mockProvider.analyzeImage).toHaveBeenCalledTimes(2);
      const firstHash = (aiAnalysisCacheRepository.findValid as jest.Mock).mock.calls[0][0]
        .inputHash;
      const secondHash = (aiAnalysisCacheRepository.findValid as jest.Mock).mock.calls[1][0]
        .inputHash;
      expect(firstHash).not.toBe(secondHash);
    });

    it("returns cached result on DB cache hit without invoking provider", async () => {
      const cachedResultData = {
        detectedItems: ["pull-up-bar"],
        score: 99,
        status: "verified",
      };

      (aiAnalysisCacheRepository.findValid as jest.Mock).mockResolvedValue({
        result: cachedResultData,
        modelName: "gemini-3.6-flash",
        expiresAt: new Date(Date.now() + 60000),
      });

      const result = await visionService.analyze(mockImage, validTask);

      expect(mockProvider.analyzeImage).not.toHaveBeenCalled();
      expect(result.metadata.cached).toBe(true);
      expect(result.metadata.latencyMs).toBe(0);
      expect(result.data.detectedItems).toEqual(["pull-up-bar"]);
      expect(result.data.score).toBe(99);
    });

    it("saves validated result to AIAnalysisCache with TTL and NEVER stores raw image bytes", async () => {
      (aiAnalysisCacheRepository.findValid as jest.Mock).mockResolvedValue(null);

      await visionService.analyze(mockImage, validTask);

      expect(aiAnalysisCacheRepository.save).toHaveBeenCalledTimes(1);
      const saveArgs = (aiAnalysisCacheRepository.save as jest.Mock).mock.calls[0][0];

      expect(saveArgs.userId).toBe(validTask.options?.userId);
      expect(saveArgs.type).toBe("vision");
      expect(saveArgs.result).toEqual({
        detectedItems: ["dumbbell", "mat"],
        score: 95,
        status: "verified",
      });
      expect(saveArgs.model).toBe("gemini-3.6-flash");
      expect(saveArgs.expiresAt).toBeInstanceOf(Date);

      expect(saveArgs).not.toHaveProperty("buffer");
      expect(saveArgs).not.toHaveProperty("image");
      expect(saveArgs).not.toHaveProperty("base64");
    });

    it("bypasses cache lookup and save when enableCache is false", async () => {
      const noCacheTask: VisionTask<TestOutput> = {
        ...validTask,
        options: {
          ...validTask.options,
          enableCache: false,
        },
      };

      await visionService.analyze(mockImage, noCacheTask);
      await visionService.analyze(mockImage, noCacheTask);

      expect(aiAnalysisCacheRepository.findValid).not.toHaveBeenCalled();
      expect(aiAnalysisCacheRepository.save).not.toHaveBeenCalled();
      expect(mockProvider.analyzeImage).toHaveBeenCalledTimes(2);
    });

    it("handles DB cache read failure gracefully without falling back to in-memory cache", async () => {
      // First populate global in-memory cache with identical task/image signature
      await visionService.analyze(mockImage, {
        ...validTask,
        cacheScope: "global",
        options: { enableCache: true },
      });

      (aiAnalysisCacheRepository.findValid as jest.Mock).mockRejectedValue(
        new Error("Mongo read timeout")
      );
      (aiAnalysisCacheRepository.save as jest.Mock).mockResolvedValue({});

      const first = await visionService.analyze(mockImage, validTask);
      const second = await visionService.analyze(mockImage, validTask);

      expect(first.metadata.cached).toBe(false);
      expect(second.metadata.cached).toBe(false);
      expect(mockProvider.analyzeImage).toHaveBeenCalledTimes(3);
    });

    it("handles DB cache write failure gracefully and never caches user data in-memory", async () => {
      (aiAnalysisCacheRepository.findValid as jest.Mock).mockResolvedValue(null);
      (aiAnalysisCacheRepository.save as jest.Mock).mockRejectedValue(
        new Error("Mongo write error")
      );

      const first = await visionService.analyze(mockImage, validTask);
      const second = await visionService.analyze(mockImage, validTask);

      expect(first.data).toEqual({
        detectedItems: ["dumbbell", "mat"],
        score: 95,
        status: "verified",
      });
      expect(first.metadata.cached).toBe(false);
      expect(second.metadata.cached).toBe(false);
      expect(mockProvider.analyzeImage).toHaveBeenCalledTimes(2);
    });
  });

  describe("Prompt, Schema, Model Cache Invalidation & Single-Flight Alignment", () => {
    function setupStatefulDbCache() {
      const dbStore = new Map<string, { result: unknown; modelName: string }>();
      (aiAnalysisCacheRepository.findValid as jest.Mock).mockImplementation(
        async ({ userId, date, type, inputHash }) => {
          return dbStore.get(`${userId}:${date}:${type}:${inputHash}`) ?? null;
        }
      );
      (aiAnalysisCacheRepository.save as jest.Mock).mockImplementation(
        async ({ userId, date, type, inputHash, result, model }) => {
          dbStore.set(`${userId}:${date}:${type}:${inputHash}`, {
            result,
            modelName: model,
          });
        }
      );
    }

    it("causes a cache miss when userPrompt changes", async () => {
      setupStatefulDbCache();

      const first = await visionService.analyze(mockImage, validTask);
      const second = await visionService.analyze(mockImage, {
        ...validTask,
        userPrompt: "Analyze this image and emphasize macro portions. Return JSON.",
      });

      expect(first.metadata.cached).toBe(false);
      expect(second.metadata.cached).toBe(false);
      expect(mockProvider.analyzeImage).toHaveBeenCalledTimes(2);
    });

    it("causes a cache miss when systemInstruction changes", async () => {
      setupStatefulDbCache();

      const first = await visionService.analyze(mockImage, validTask);
      const second = await visionService.analyze(mockImage, {
        ...validTask,
        systemInstruction: "You are an updated strict sports nutritionist vision model.",
      });

      expect(first.metadata.cached).toBe(false);
      expect(second.metadata.cached).toBe(false);
      expect(mockProvider.analyzeImage).toHaveBeenCalledTimes(2);
    });

    it("causes a cache miss when model ID changes", async () => {
      setupStatefulDbCache();
      mockProvider.analyzeImage
        .mockResolvedValueOnce({ ...validProviderResponse, modelName: "gemini-3.6-flash" })
        .mockResolvedValueOnce({ ...validProviderResponse, modelName: "gemini-3.8-flash" });

      const first = await visionService.analyze(mockImage, validTask);
      const second = await visionService.analyze(mockImage, {
        ...validTask,
        options: {
          ...validTask.options,
          model: "gemini-3.8-flash",
        },
      });

      expect(first.metadata.cached).toBe(false);
      expect(second.metadata.cached).toBe(false);
      expect(second.metadata.modelName).toBe("gemini-3.8-flash");
      expect(mockProvider.analyzeImage).toHaveBeenCalledTimes(2);
    });

    it("causes a cache miss when Zod schema definition changes even if version is unchanged", async () => {
      setupStatefulDbCache();

      const ExtendedSchema = z.object({
        detectedItems: z.array(z.string()),
        score: z.number().min(0).max(100),
        status: z.enum(["verified", "rejected", "uncertain"]),
        notes: z.string().optional(),
      });

      const first = await visionService.analyze(mockImage, validTask);
      const second = await visionService.analyze(mockImage, {
        ...validTask,
        schema: ExtendedSchema as any,
      });

      expect(first.metadata.cached).toBe(false);
      expect(second.metadata.cached).toBe(false);
      expect(mockProvider.analyzeImage).toHaveBeenCalledTimes(2);
    });

    it("coalesces concurrent requests with identical image, task, and user into one provider call", async () => {
      (aiAnalysisCacheRepository.findValid as jest.Mock).mockResolvedValue(null);

      mockProvider.analyzeImage.mockImplementation(
        () =>
          new Promise((resolve) =>
            setTimeout(() => resolve(validProviderResponse), 30)
          )
      );

      const [res1, res2] = await Promise.all([
        visionService.analyze(mockImage, validTask),
        visionService.analyze(mockImage, validTask),
      ]);

      expect(mockProvider.analyzeImage).toHaveBeenCalledTimes(1);
      expect(res1.data).toEqual(res2.data);
    });

    it("does not coalesce concurrent requests across different users, prompts, or models", async () => {
      (aiAnalysisCacheRepository.findValid as jest.Mock).mockResolvedValue(null);

      mockProvider.analyzeImage.mockImplementation(
        async (_img, instructions) =>
          new Promise((resolve) =>
            setTimeout(
              () =>
                resolve({
                  ...validProviderResponse,
                  modelName: instructions.model || "gemini-3.6-flash",
                }),
              20
            )
          )
      );

      await Promise.all([
        visionService.analyze(mockImage, validTask),
        visionService.analyze(mockImage, {
          ...validTask,
          options: { ...validTask.options, userId: "507f1f77bcf86cd799439012" },
        }),
        visionService.analyze(mockImage, {
          ...validTask,
          userPrompt: "Different prompt text",
        }),
        visionService.analyze(mockImage, {
          ...validTask,
          options: { ...validTask.options, model: "gemini-3.8-flash" },
        }),
      ]);

      expect(mockProvider.analyzeImage).toHaveBeenCalledTimes(4);
    });
  });

  describe("Cancellation Propagation", () => {
    it("rejects immediately when task.options.abortSignal is already aborted", async () => {
      const controller = new AbortController();
      controller.abort();

      await expect(
        visionService.analyze(mockImage, {
          ...validTask,
          options: { ...validTask.options, abortSignal: controller.signal },
        })
      ).rejects.toThrow(VisionCancelledError);

      expect(aiAnalysisCacheRepository.findValid).not.toHaveBeenCalled();
      expect(mockProvider.analyzeImage).not.toHaveBeenCalled();
    });

    it("propagates caller cancellation to provider AbortSignal and cleans up listeners", async () => {
      (aiAnalysisCacheRepository.findValid as jest.Mock).mockResolvedValue(null);
      const controller = new AbortController();
      const removeListenerSpy = jest.spyOn(controller.signal, "removeEventListener");
      let providerSignal: AbortSignal | undefined;

      mockProvider.analyzeImage.mockImplementationOnce(async (_img, instructions) => {
        providerSignal = instructions.abortSignal;
        return new Promise((_resolve, reject) => {
          instructions.abortSignal?.addEventListener("abort", () => {
            reject(new VisionCancelledError("Aborted in mock provider"));
          });
        });
      });

      const promise = visionService.analyze(mockImage, {
        ...validTask,
        options: { ...validTask.options, abortSignal: controller.signal },
      });

      await Promise.resolve();
      await Promise.resolve();
      expect(providerSignal).toBeDefined();
      expect(providerSignal?.aborted).toBe(false);

      controller.abort();

      await expect(promise).rejects.toThrow(VisionCancelledError);
      expect(providerSignal?.aborted).toBe(true);
      expect(removeListenerSpy).toHaveBeenCalledWith("abort", expect.any(Function));
      expect(aiAnalysisCacheRepository.save).not.toHaveBeenCalled();
    });

    it("keeps shared single-flight execution alive if only one of two coalesced callers cancels", async () => {
      (aiAnalysisCacheRepository.findValid as jest.Mock).mockResolvedValue(null);
      const controller1 = new AbortController();
      const controller2 = new AbortController();
      let providerSignal: AbortSignal | undefined;

      mockProvider.analyzeImage.mockImplementationOnce(async (_img, instructions) => {
        providerSignal = instructions.abortSignal;
        return new Promise((resolve) =>
          setTimeout(() => resolve(validProviderResponse), 40)
        );
      });

      const p1 = visionService.analyze(mockImage, {
        ...validTask,
        options: { ...validTask.options, abortSignal: controller1.signal },
      });
      const p2 = visionService.analyze(mockImage, {
        ...validTask,
        options: { ...validTask.options, abortSignal: controller2.signal },
      });

      await Promise.resolve();
      controller1.abort();

      await expect(p1).rejects.toThrow(VisionCancelledError);
      expect(providerSignal?.aborted).toBe(false);

      const res2 = await p2;
      expect(res2.data.score).toBe(95);
      expect(mockProvider.analyzeImage).toHaveBeenCalledTimes(1);
    });

    it("aborts shared single-flight provider work when all coalesced callers cancel", async () => {
      (aiAnalysisCacheRepository.findValid as jest.Mock).mockResolvedValue(null);
      const controller1 = new AbortController();
      const controller2 = new AbortController();
      let providerSignal: AbortSignal | undefined;

      mockProvider.analyzeImage.mockImplementationOnce(async (_img, instructions) => {
        providerSignal = instructions.abortSignal;
        return new Promise((_resolve, reject) => {
          instructions.abortSignal?.addEventListener("abort", () => {
            reject(new VisionCancelledError("All callers cancelled"));
          });
        });
      });

      const p1 = visionService.analyze(mockImage, {
        ...validTask,
        options: { ...validTask.options, abortSignal: controller1.signal },
      });
      const p2 = visionService.analyze(mockImage, {
        ...validTask,
        options: { ...validTask.options, abortSignal: controller2.signal },
      });

      await Promise.resolve();
      controller1.abort();
      await expect(p1).rejects.toThrow(VisionCancelledError);
      expect(providerSignal?.aborted).toBe(false);

      controller2.abort();
      await expect(p2).rejects.toThrow(VisionCancelledError);
      expect(providerSignal?.aborted).toBe(true);
    });

    it("prevents immediate retry after final-waiter cancellation from joining an unwinding aborted flight and cleans up maps across all paths (H1)", async () => {
      (aiAnalysisCacheRepository.findValid as jest.Mock).mockResolvedValue(null);

      // 1-3: Waiter 1 & 2 share Flight #1; Waiter 1 cancels (Flight #1 stays alive for Waiter 2), Waiter 2 cancels (aborts Flight #1).
      // 4-5: Flight #1 stays unwinding (deferred promise not settled yet) while immediate retry Request #3 starts -> gets Flight #2!
      let flight1Signal: AbortSignal | undefined;
      let releaseFlight1Settling!: (err: Error) => void;
      const flight1Started = new Promise<void>((resolve) => {
        mockProvider.analyzeImage.mockImplementationOnce(async (_img, instructions) => {
          flight1Signal = instructions.abortSignal;
          resolve();
          return new Promise<never>((_res, reject) => {
            releaseFlight1Settling = reject;
          });
        });
      });

      let flight2Signal: AbortSignal | undefined;
      let resolveFlight2!: (val: VisionProviderResult) => void;
      const flight2Started = new Promise<void>((resolve) => {
        mockProvider.analyzeImage.mockImplementationOnce(async (_img, instructions) => {
          flight2Signal = instructions.abortSignal;
          resolve();
          return new Promise<VisionProviderResult>((res) => {
            resolveFlight2 = res;
          });
        });
      });

      const c1 = new AbortController();
      const c2 = new AbortController();

      const p1 = visionService.analyze(mockImage, {
        ...validTask,
        options: { ...validTask.options, abortSignal: c1.signal },
      });
      const p2 = visionService.analyze(mockImage, {
        ...validTask,
        options: { ...validTask.options, abortSignal: c2.signal },
      });

      await flight1Started;
      expect(mockProvider.analyzeImage).toHaveBeenCalledTimes(1);
      expect(getActiveVisionFlightCount()).toBe(1);
      expect(getInFlightRequestCount()).toBe(1);

      // Waiter 1 cancels; Waiter 2 keeps Flight #1 alive
      c1.abort();
      await expect(p1).rejects.toThrow(VisionCancelledError);
      expect(flight1Signal?.aborted).toBe(false);

      // Waiter 2 (last waiter) cancels; Flight #1 aborts, yet its promise is still unwinding
      c2.abort();
      await expect(p2).rejects.toThrow(VisionCancelledError);
      expect(flight1Signal?.aborted).toBe(true);
      expect(getInFlightRequestCount()).toBe(1); // Still unwinding in withSingleFlight!

      // Immediate retry arrives BEFORE Flight #1 settles -> MUST start Flight #2 cleanly
      const c3 = new AbortController();
      const p3 = visionService.analyze(mockImage, {
        ...validTask,
        options: { ...validTask.options, abortSignal: c3.signal },
      });

      await flight2Started;
      expect(mockProvider.analyzeImage).toHaveBeenCalledTimes(2);
      expect(flight2Signal?.aborted).toBe(false);
      expect(getActiveVisionFlightCount()).toBe(1);
      expect(getInFlightRequestCount()).toBe(2); // Unwinding Flight #1 + active Flight #2

      // Now Flight #1 finishes unwinding while Flight #2 resolves -> Flight #1 must NOT delete Flight #2 or break it
      releaseFlight1Settling(new VisionCancelledError("Flight 1 unwound"));
      await Promise.resolve();
      await Promise.resolve();
      expect(flight2Signal?.aborted).toBe(false);

      resolveFlight2(validProviderResponse);
      const retryResult = await p3;
      expect(retryResult.data.score).toBe(95);
      // Cache write must only come from retry (cancelled Flight #1 never cached)
      expect(aiAnalysisCacheRepository.save).toHaveBeenCalledTimes(1);

      // 7-8: Successful & failed inferences clean up both flight maps completely
      expect(getActiveVisionFlightCount()).toBe(0);
      expect(getInFlightRequestCount()).toBe(0);

      mockProvider.analyzeImage.mockRejectedValueOnce(new Error("Transient failure"));
      await expect(visionService.analyze(mockImage, validTask)).rejects.toThrow();
      expect(getActiveVisionFlightCount()).toBe(0);
      expect(getInFlightRequestCount()).toBe(0);

      // 9: Subsequent identical request succeeds cleanly
      mockProvider.analyzeImage.mockResolvedValueOnce(validProviderResponse);
      const finalResult = await visionService.analyze(mockImage, validTask);
      expect(finalResult.data.score).toBe(95);
      expect(getActiveVisionFlightCount()).toBe(0);
      expect(getInFlightRequestCount()).toBe(0);
    });
  });

  describe("Security and Privacy", () => {
    it("operates entirely on sanitized buffer without external URL dependency", async () => {
      (aiAnalysisCacheRepository.findValid as jest.Mock).mockResolvedValue(null);

      const result = await visionService.analyze(mockImage, validTask);

      expect(result.metadata.imageHash).toBe(hashImageBuffer(sampleBuffer));
      expect(result.metadata.imageDimensions).toEqual({ width: 1280, height: 720 });
      expect(result.metadata).not.toHaveProperty("url");
      expect(result.metadata).not.toHaveProperty("publicUrl");
      expect(result.metadata).not.toHaveProperty("cloudinaryUrl");
    });
  });
});
