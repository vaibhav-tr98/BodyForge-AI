import {
  GeminiVisionProvider,
  ALLOWED_GEMINI_VISION_MODELS,
} from "../geminiVision.provider";
import {
  VisionCancelledError,
  VisionInternalError,
  VisionOutputValidationError,
  VisionQuotaExceededError,
  VisionRateLimitError,
  VisionSafetyBlockedError,
  VisionTaskError,
  VisionTimeoutError,
  VisionUnavailableError,
  normalizeProviderError,
} from "../vision.errors";
import { SanitizedImageInput } from "../vision.types";
import { env } from "../../../config/env";

describe("GeminiVisionProvider Tests", () => {
  let generateContentMock: jest.Mock;
  let evalSpy: jest.SpyInstance;
  let provider: GeminiVisionProvider;

  const validJpegHeader = Buffer.from([
    0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9,
  ]);

  const mockImage: SanitizedImageInput = {
    buffer: validJpegHeader,
    mimeType: "image/jpeg",
    width: 640,
    height: 480,
    sizeBytes: validJpegHeader.length,
  };

  const defaultInstructions = {
    systemInstruction: "You are an AI assistant.",
    userPrompt: "Describe this fitness meal image in JSON.",
    maxOutputTokens: 512,
    temperature: 0.1,
    timeoutMs: 5000,
  };

  beforeEach(() => {
    generateContentMock = jest.fn();
    evalSpy = jest.spyOn(global, "eval").mockResolvedValue({
      GoogleGenAI: class {
        models = {
          generateContent: generateContentMock,
        };
      },
    });
    provider = new GeminiVisionProvider("gemini-3.6-flash");
    jest.useFakeTimers();
    jest.spyOn(global, "setTimeout");
    jest.spyOn(global, "clearTimeout");
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  describe("Model Resolution and Allowlist", () => {
    it("excludes deprecated Gemini 1.5 and 2.5 models from the approved allowlist", () => {
      expect(ALLOWED_GEMINI_VISION_MODELS).toContain("gemini-3.6-flash");
      expect(ALLOWED_GEMINI_VISION_MODELS).toContain("gemini-3.8-flash");
      expect(ALLOWED_GEMINI_VISION_MODELS).toContain("gemini-3.5-flash-lite");
      expect(ALLOWED_GEMINI_VISION_MODELS as readonly string[]).not.toContain(
        "gemini-1.5-flash"
      );
      expect(ALLOWED_GEMINI_VISION_MODELS as readonly string[]).not.toContain(
        "gemini-2.5-flash"
      );
      expect(ALLOWED_GEMINI_VISION_MODELS as readonly string[]).not.toContain(
        "gemini-2.5-pro"
      );
    });

    it("accepts gemini-3.5-flash-lite as configured defaultModel and sends it to generateContent", async () => {
      const stagingProvider = new GeminiVisionProvider("gemini-3.5-flash-lite");
      expect(stagingProvider.defaultModel).toBe("gemini-3.5-flash-lite");

      generateContentMock.mockResolvedValueOnce({
        text: '{"result": "ok"}',
        candidates: [{ finishReason: "STOP" }],
      });

      const result = await stagingProvider.analyzeImage(mockImage, defaultInstructions);
      expect(result.modelName).toBe("gemini-3.5-flash-lite");
      expect(generateContentMock).toHaveBeenCalledWith(
        expect.objectContaining({ model: "gemini-3.5-flash-lite" })
      );
    });

    it("uses default model when no model override is provided", async () => {
      generateContentMock.mockResolvedValueOnce({
        text: '{"result": "ok"}',
        candidates: [{ finishReason: "STOP" }],
      });

      const result = await provider.analyzeImage(mockImage, defaultInstructions);
      expect(result.modelName).toBe("gemini-3.6-flash");
      expect(generateContentMock).toHaveBeenCalledWith(
        expect.objectContaining({ model: "gemini-3.6-flash" })
      );
    });

    it("rejects invalid defaultModel configuration in constructor instead of falling back", () => {
      expect(() => new GeminiVisionProvider("")).toThrow(
        /Invalid Gemini vision model configuration/
      );
      expect(() => new GeminiVisionProvider("gemini-1.5-flash")).toThrow(
        /Invalid Gemini vision model configuration/
      );
      expect(() => new GeminiVisionProvider("unauthorized-model")).toThrow(
        /Invalid Gemini vision model configuration/
      );
    });

    it("accepts allowed model overrides from the allowlist", async () => {
      for (const model of ALLOWED_GEMINI_VISION_MODELS) {
        generateContentMock.mockResolvedValueOnce({
          text: '{"result": "ok"}',
          candidates: [{ finishReason: "STOP" }],
        });

        const result = await provider.analyzeImage(mockImage, {
          ...defaultInstructions,
          model,
        });
        expect(result.modelName).toBe(model);
        expect(generateContentMock).toHaveBeenCalledWith(
          expect.objectContaining({ model })
        );
      }
    });

    it("rejects unsupported task-level model overrides with VisionTaskError instead of silently falling back", async () => {
      for (const badModel of ["unauthorized-custom-model", "gemini-1.5-flash", "   "]) {
        await expect(
          provider.analyzeImage(mockImage, {
            ...defaultInstructions,
            model: badModel,
          })
        ).rejects.toThrow(VisionTaskError);
      }

      expect(generateContentMock).not.toHaveBeenCalled();
    });
  });

  describe("Payload Construction", () => {
    it("constructs correct inlineData, separates instructions, and passes AbortSignal to generateContent", async () => {
      generateContentMock.mockResolvedValueOnce({
        text: '{"verified": true}',
        candidates: [{ finishReason: "STOP" }],
      });

      await provider.analyzeImage(mockImage, defaultInstructions);

      expect(generateContentMock).toHaveBeenCalledWith({
        model: "gemini-3.6-flash",
        contents: [
          {
            inlineData: {
              mimeType: "image/jpeg",
              data: mockImage.buffer.toString("base64"),
            },
          },
          {
            text: defaultInstructions.userPrompt,
          },
        ],
        config: {
          systemInstruction: defaultInstructions.systemInstruction,
          responseMimeType: "application/json",
          maxOutputTokens: 512,
          temperature: 0.1,
          abortSignal: expect.any(AbortSignal),
        },
      });
    });
  });

  describe("Response and Safety Handling", () => {
    it("returns raw text and metadata on successful generation", async () => {
      const responsePayload = '{"meal": "oatmeal", "calories": 300}';
      generateContentMock.mockResolvedValueOnce({
        text: responsePayload,
        candidates: [{ finishReason: "STOP", safetyRatings: [] }],
      });

      const result = await provider.analyzeImage(mockImage, defaultInstructions);

      expect(result.rawText).toBe(responsePayload);
      expect(result.modelName).toBe("gemini-3.6-flash");
      expect(result.finishReason).toBe("STOP");
    });

    it("throws VisionSafetyBlockedError when finishReason is SAFETY or BLOCKLIST", async () => {
      generateContentMock.mockResolvedValueOnce({
        text: "",
        candidates: [
          {
            finishReason: "SAFETY",
            safetyRatings: [{ category: "HARM_CATEGORY_HARASSMENT", probability: "HIGH" }],
          },
        ],
      });

      await expect(
        provider.analyzeImage(mockImage, defaultInstructions)
      ).rejects.toThrow(VisionSafetyBlockedError);
    });

    it("throws VisionOutputValidationError when model returns empty or whitespace-only text", async () => {
      generateContentMock.mockResolvedValueOnce({
        text: "   ",
        candidates: [{ finishReason: "STOP" }],
      });

      await expect(
        provider.analyzeImage(mockImage, defaultInstructions)
      ).rejects.toThrow(VisionOutputValidationError);
    });
  });

  describe("Timeout, Cancellation, Retries, and Cleanup", () => {
    it("aborts generateContent AbortSignal and throws VisionTimeoutError when duration exceeds timeoutMs", async () => {
      let capturedSignal: AbortSignal | undefined;
      generateContentMock.mockImplementationOnce((params: any) => {
        capturedSignal = params.config.abortSignal;
        return new Promise((resolve) => setTimeout(resolve, 10000));
      });

      const promise = provider.analyzeImage(mockImage, {
        ...defaultInstructions,
        timeoutMs: 1000,
      });

      await Promise.resolve();
      await Promise.resolve();
      expect(capturedSignal).toBeDefined();
      expect(capturedSignal?.aborted).toBe(false);

      // Fast-forward past timeoutMs
      jest.advanceTimersByTime(1000);

      await expect(promise).rejects.toThrow(VisionTimeoutError);
      expect(capturedSignal?.aborted).toBe(true);
      expect(clearTimeout).toHaveBeenCalled();
    });

    it("rejects invalid timeoutMs configuration with VisionTaskError", async () => {
      await expect(
        provider.analyzeImage(mockImage, {
          ...defaultInstructions,
          timeoutMs: 0,
        })
      ).rejects.toThrow(VisionTaskError);

      await expect(
        provider.analyzeImage(mockImage, {
          ...defaultInstructions,
          timeoutMs: -100,
        })
      ).rejects.toThrow(VisionTaskError);

      expect(generateContentMock).not.toHaveBeenCalled();
    });

    it("rejects immediately with VisionCancelledError when caller AbortSignal is pre-aborted", async () => {
      const controller = new AbortController();
      controller.abort();

      await expect(
        provider.analyzeImage(mockImage, {
          ...defaultInstructions,
          abortSignal: controller.signal,
        })
      ).rejects.toThrow(VisionCancelledError);

      expect(generateContentMock).not.toHaveBeenCalled();
      expect(setTimeout).not.toHaveBeenCalled();
    });

    it("aborts in-flight generateContent request on caller cancellation and cleans up timers/listeners", async () => {
      const controller = new AbortController();
      const removeListenerSpy = jest.spyOn(controller.signal, "removeEventListener");
      let capturedSignal: AbortSignal | undefined;

      generateContentMock.mockImplementationOnce((params: any) => {
        capturedSignal = params.config.abortSignal;
        return new Promise((_resolve, reject) => {
          params.config.abortSignal.addEventListener("abort", () => {
            const abortErr = new Error("Request aborted");
            abortErr.name = "AbortError";
            reject(abortErr);
          });
        });
      });

      const promise = provider.analyzeImage(mockImage, {
        ...defaultInstructions,
        timeoutMs: 30000,
        abortSignal: controller.signal,
      });

      await Promise.resolve();
      await Promise.resolve();
      expect(capturedSignal).toBeDefined();
      expect(capturedSignal?.aborted).toBe(false);

      controller.abort();

      await expect(promise).rejects.toThrow(VisionCancelledError);
      expect(capturedSignal?.aborted).toBe(true);
      expect(clearTimeout).toHaveBeenCalled();
      expect(removeListenerSpy).toHaveBeenCalledWith("abort", expect.any(Function));
    });

    it("stops retrying and clears backoff timer when caller cancels during retry backoff", async () => {
      const controller = new AbortController();
      const removeListenerSpy = jest.spyOn(controller.signal, "removeEventListener");
      const error503 = new Error("503 This model is currently experiencing high demand.");
      generateContentMock.mockRejectedValueOnce(error503);

      const promise = provider.analyzeImage(mockImage, {
        ...defaultInstructions,
        timeoutMs: 60000,
        abortSignal: controller.signal,
      });

      // Allow attempt 1 to fail and enter the 5000ms retry backoff timer
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();

      expect(generateContentMock).toHaveBeenCalledTimes(1);
      expect(setTimeout).toHaveBeenCalledWith(expect.any(Function), 5000);

      controller.abort();

      await expect(promise).rejects.toThrow(VisionCancelledError);
      expect(generateContentMock).toHaveBeenCalledTimes(1);
      expect(clearTimeout).toHaveBeenCalled();
      expect(removeListenerSpy).toHaveBeenCalledWith("abort", expect.any(Function));
    });

    it("cleans up timeout timer and caller abort listener on successful completion", async () => {
      const controller = new AbortController();
      const removeListenerSpy = jest.spyOn(controller.signal, "removeEventListener");

      generateContentMock.mockResolvedValueOnce({
        text: '{"status": "ok"}',
        candidates: [{ finishReason: "STOP" }],
      });

      const result = await provider.analyzeImage(mockImage, {
        ...defaultInstructions,
        abortSignal: controller.signal,
      });

      expect(result.rawText).toBe('{"status": "ok"}');
      expect(clearTimeout).toHaveBeenCalled();
      expect(removeListenerSpy).toHaveBeenCalledWith("abort", expect.any(Function));
    });

    it("retries on temporary 503 error and succeeds on the next attempt", async () => {
      const error503 = new Error("503 This model is currently experiencing high demand.");
      generateContentMock
        .mockRejectedValueOnce(error503)
        .mockResolvedValueOnce({
          text: '{"status": "recovered"}',
          candidates: [{ finishReason: "STOP" }],
        });

      const promise = provider.analyzeImage(mockImage, {
        ...defaultInstructions,
        timeoutMs: 60000,
      });

      // Allow attempt 1 to execute and enter retry timer
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();

      expect(generateContentMock).toHaveBeenCalledTimes(1);

      // Advance retry backoff timer (5000ms)
      jest.advanceTimersByTime(5000);
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();

      const result = await promise;
      expect(result.rawText).toBe('{"status": "recovered"}');
      expect(generateContentMock).toHaveBeenCalledTimes(2);
    });

    it("retries on temporary 429 rate limit error and succeeds on the next attempt", async () => {
      const error429 = new Error("Error 429: Rate limit exceeded. retryDelay: 6s");
      generateContentMock
        .mockRejectedValueOnce(error429)
        .mockResolvedValueOnce({
          text: '{"status": "recovered_after_429"}',
          candidates: [{ finishReason: "STOP" }],
        });

      const promise = provider.analyzeImage(mockImage, {
        ...defaultInstructions,
        timeoutMs: 60000,
      });

      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();

      expect(generateContentMock).toHaveBeenCalledTimes(1);

      // Advance retry timer (6000ms from retryDelay: 6s)
      jest.advanceTimersByTime(6000);
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();

      const result = await promise;
      expect(result.rawText).toBe('{"status": "recovered_after_429"}');
      expect(generateContentMock).toHaveBeenCalledTimes(2);
    });

    it("enforces request timeoutMs as overall deadline so retries exceeding remaining budget are skipped", async () => {
      const error503 = new Error("503 This model is currently experiencing high demand.");
      generateContentMock.mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            setTimeout(() => reject(error503), 5000);
          })
      );

      const promise = provider.analyzeImage(mockImage, {
        ...defaultInstructions,
        timeoutMs: 8000,
      });

      await Promise.resolve();
      await Promise.resolve();

      // Advance past the 5000ms failed attempt; remaining budget is 3000ms < 5000ms backoff so no 2nd attempt runs
      jest.advanceTimersByTime(5000);
      await expect(promise).rejects.toThrow(VisionUnavailableError);
      expect(generateContentMock).toHaveBeenCalledTimes(1);
    });

    it("does not retry on quota exhaustion and immediately throws VisionQuotaExceededError", async () => {
      const errorQuota = new Error("RESOURCE_EXHAUSTED: explicit quota exhaustion reached");
      generateContentMock.mockRejectedValueOnce(errorQuota);

      await expect(
        provider.analyzeImage(mockImage, defaultInstructions)
      ).rejects.toThrow(VisionQuotaExceededError);

      expect(generateContentMock).toHaveBeenCalledTimes(1);
    });

    it("throws VisionInternalError when GEMINI_API_KEY is not configured", async () => {
      const originalKey = env.geminiApiKey;
      try {
        (env as any).geminiApiKey = "";
        await expect(
          provider.analyzeImage(mockImage, defaultInstructions)
        ).rejects.toThrow(VisionInternalError);
      } finally {
        (env as any).geminiApiKey = originalKey;
      }
    });
  });

  describe("normalizeProviderError Helper", () => {
    it("preserves instances of VisionError without modification", () => {
      const customError = new VisionSafetyBlockedError("Custom block");
      expect(normalizeProviderError(customError)).toBe(customError);
    });

    it("normalizes AbortError to VisionCancelledError", () => {
      const abortErr = new Error("The operation was aborted");
      abortErr.name = "AbortError";
      const normalized = normalizeProviderError(abortErr);
      expect(normalized).toBeInstanceOf(VisionCancelledError);
      expect(normalized.statusCode).toBe(499);
    });

    it("normalizes timeout messages to VisionTimeoutError", () => {
      const timeoutErr = new Error("Deadline exceeded: operation timed out");
      const normalized = normalizeProviderError(timeoutErr);
      expect(normalized).toBeInstanceOf(VisionTimeoutError);
      expect(normalized.statusCode).toBe(504);
    });

    it("normalizes rate limit messages to VisionRateLimitError and extracts retryDelay", () => {
      const rateLimitErr = new Error("Error 429: Rate limit exceeded. retryDelay: 15s");
      const normalized = normalizeProviderError(rateLimitErr);
      expect(normalized).toBeInstanceOf(VisionRateLimitError);
      expect(normalized.statusCode).toBe(429);
      expect((normalized as VisionRateLimitError).retryAfterMs).toBe(15000);
    });

    it("normalizes quota exhaustion to VisionQuotaExceededError", () => {
      const quotaErr = new Error("RESOURCE_EXHAUSTED: explicit quota exhaustion reached");
      const normalized = normalizeProviderError(quotaErr);
      expect(normalized).toBeInstanceOf(VisionQuotaExceededError);
      expect(normalized.statusCode).toBe(503);
    });

    it("normalizes 503 and high demand errors to VisionUnavailableError", () => {
      const serverErr = new Error("503 Service Unavailable: High demand");
      const normalized = normalizeProviderError(serverErr);
      expect(normalized).toBeInstanceOf(VisionUnavailableError);
      expect(normalized.statusCode).toBe(503);
    });

    it("normalizes safety and content block messages to VisionSafetyBlockedError", () => {
      const safetyErr = new Error("Response was blocked by safety policy");
      const normalized = normalizeProviderError(safetyErr);
      expect(normalized).toBeInstanceOf(VisionSafetyBlockedError);
      expect(normalized.statusCode).toBe(422);
    });

    it("normalizes unexpected errors to VisionInternalError without leaking details", () => {
      const unkErr = new Error("Database connection dropped or unexpected null ref");
      const normalized = normalizeProviderError(unkErr);
      expect(normalized).toBeInstanceOf(VisionInternalError);
      expect(normalized.statusCode).toBe(500);
    });
  });
});
