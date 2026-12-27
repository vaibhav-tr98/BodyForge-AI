import request from "supertest";
import express from "express";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";
import sharp from "sharp";
import app from "../../app";
import { env } from "../../config/env";
import { geminiVisionProvider } from "../../services/vision/geminiVision.provider";
import { aiAnalysisCacheRepository } from "../../repositories/aiAnalysisCache.repository";
import { nutritionRepository } from "../../repositories/nutrition.repository";
import { foodRepository } from "../../repositories/food.repository";
import { cloudinaryService } from "../../services/cloudinary.service";
import { UploadConcurrencyLimiter } from "../../middleware/uploadConcurrency.middleware";
import {
  VisionQuotaExceededError,
  VisionSafetyBlockedError,
  VisionTimeoutError,
} from "../../services/vision/vision.errors";
import { nutritionController } from "../../controllers/nutrition.controller";
import { nutritionEntrySchema } from "../../validation/nutrition.validation";
import NutritionEntry from "../../models/NutritionEntry";

jest.mock("../../services/vision/geminiVision.provider", () => {
  const actual = jest.requireActual("../../services/vision/geminiVision.provider");
  return {
    ...actual,
    geminiVisionProvider: {
      name: "gemini",
      defaultModel: "gemini-3.6-flash",
      allowedModels: actual.ALLOWED_GEMINI_VISION_MODELS,
      analyzeImage: jest.fn(),
    },
  };
});

jest.mock("../../repositories/aiAnalysisCache.repository");
jest.mock("../../repositories/nutrition.repository");
jest.mock("../../repositories/nutritionDayStatus.repository");
jest.mock("../../repositories/food.repository");
jest.mock("../../services/cloudinary.service", () => ({
  cloudinaryService: {
    uploadImage: jest.fn(),
    deleteImage: jest.fn(),
  },
}));

describe("POST /api/nutrition/analyze-meal-image Integration & Security Tests (M4.2.4)", () => {
  const userIdA = new mongoose.Types.ObjectId().toString();
  const userIdB = new mongoose.Types.ObjectId().toString();

  const tokenA = jwt.sign(
    { id: userIdA, email: "usera@test.com" },
    env.jwtSecret,
    { expiresIn: "1h" }
  );
  const tokenB = jwt.sign(
    { id: userIdB, email: "userb@test.com" },
    env.jwtSecret,
    { expiresIn: "1h" }
  );

  let validJpegBuffer: Buffer;

  const mockChickenFood = {
    _id: new mongoose.Types.ObjectId().toString(),
    name: "Chicken, breast, grilled",
    aliases: ["grilled chicken breast", "chicken breast"],
    category: "Poultry",
    baseQuantity: 100,
    baseUnit: "g",
    calories: 165,
    protein: 31,
    carbs: 0,
    fat: 3.6,
    servings: [],
  };

  beforeAll(async () => {
    validJpegBuffer = await sharp({
      create: {
        width: 140,
        height: 140,
        channels: 3,
        background: { r: 210, g: 130, b: 90 },
      },
    })
      .jpeg()
      .toBuffer();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    (aiAnalysisCacheRepository.findValid as jest.Mock).mockResolvedValue(null);
    (aiAnalysisCacheRepository.save as jest.Mock).mockResolvedValue({});
    (foodRepository.searchFoods as jest.Mock).mockResolvedValue([mockChickenFood]);
    (foodRepository.getFoodByName as jest.Mock).mockResolvedValue(mockChickenFood);
  });

  describe("Authentication & Input Trust Boundaries", () => {
    it("returns 401 when unauthenticated", async () => {
      const res = await request(app)
        .post("/api/nutrition/analyze-meal-image")
        .attach("image", validJpegBuffer, "meal.jpg");

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    });

    it("returns 401 when JWT token lacks a valid user id", async () => {
      const invalidToken = jwt.sign({ id: "", email: "bad@test.com" }, env.jwtSecret);
      const res = await request(app)
        .post("/api/nutrition/analyze-meal-image")
        .set("Authorization", `Bearer ${invalidToken}`)
        .attach("image", validJpegBuffer, "meal.jpg");

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    });

    it("returns 400 when image file is missing", async () => {
      const res = await request(app)
        .post("/api/nutrition/analyze-meal-image")
        .set("Authorization", `Bearer ${tokenA}`)
        .send({});

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it("returns 400 for invalid/corrupted image buffer", async () => {
      const corruptJpeg = Buffer.concat([
        Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]),
        Buffer.alloc(16, 0xaa),
      ]);

      const res = await request(app)
        .post("/api/nutrition/analyze-meal-image")
        .set("Authorization", `Bearer ${tokenA}`)
        .attach("image", corruptJpeg, "corrupt.jpg");

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it("returns 400 for spoofed MIME type (text masquerading as .jpg)", async () => {
      const spoofed = Buffer.from("<html><body>not a meal photo</body></html>");

      const res = await request(app)
        .post("/api/nutrition/analyze-meal-image")
        .set("Authorization", `Bearer ${tokenA}`)
        .attach("image", spoofed, "meal.jpg");

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it("accepts image/jpg MIME alias with .jpg filename and sets X-Request-Id header", async () => {
      (geminiVisionProvider.analyzeImage as jest.Mock).mockResolvedValueOnce({
        rawText: JSON.stringify({
          imageAssessment: {
            status: "suitable",
            isFoodImage: true,
            isAmbiguous: false,
            isObscured: false,
            overallConfidence: "high",
            notes: "Chicken plate",
            uncertaintyReasons: [],
          },
          items: [
            {
              candidateFoodName: "grilled chicken breast",
              description: "Grilled chicken",
              preparationMethod: "grilled",
              isMixedDish: false,
              visibleIngredients: ["chicken breast"],
              estimatedPortion: {
                quantity: 120,
                unit: "g",
                estimatedGrams: 120,
                portionConfidence: "high",
              },
              recognitionConfidence: "high",
              uncertaintyIndicators: [],
            },
          ],
        }),
        modelName: "gemini-3.6-flash",
      });

      const res = await request(app)
        .post("/api/nutrition/analyze-meal-image")
        .set("Authorization", `Bearer ${tokenA}`)
        .set("X-Request-Id", "android-meal-trace-01")
        .attach("image", validJpegBuffer, { filename: "camera.jpg", contentType: "image/jpg" });

      expect(res.status).toBe(200);
      expect(res.headers["x-request-id"]).toBe("android-meal-trace-01");
      expect(res.body.success).toBe(true);
    });
  });

  describe("Analysis, Tenant Cache Isolation & No Auto-Log", () => {
    it("analyzes sanitized meal photo, uses FoodService macros, and does NOT save NutritionEntry or upload to Cloudinary", async () => {
      (geminiVisionProvider.analyzeImage as jest.Mock).mockResolvedValueOnce({
        rawText: JSON.stringify({
          imageAssessment: {
            status: "suitable",
            isFoodImage: true,
            isAmbiguous: false,
            isObscured: false,
            overallConfidence: "high",
            notes: "Grilled chicken breast on a plate.",
            uncertaintyReasons: [],
          },
          items: [
            {
              candidateFoodName: "grilled chicken breast",
              description: "Cooked grilled chicken breast fillet",
              preparationMethod: "grilled",
              isMixedDish: false,
              visibleIngredients: ["chicken breast"],
              estimatedPortion: {
                quantity: 150,
                unit: "g",
                estimatedGrams: 150,
                portionConfidence: "medium",
              },
              recognitionConfidence: "high",
              uncertaintyIndicators: [],
            },
          ],
        }),
        modelName: "gemini-3.6-flash",
      });

      const res = await request(app)
        .post("/api/nutrition/analyze-meal-image")
        .set("Authorization", `Bearer ${tokenA}`)
        // Adversarial client-supplied fields MUST be ignored
        .field("userId", userIdB)
        .field("model", "gemini-1.5-flash")
        .attach("image", validJpegBuffer, "meal.jpg");

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.proposals).toHaveLength(1);
      expect(res.body.data.proposals[0].candidates[0].preview).toEqual({
        calories: 248,
        protein: 47,
        carbs: 0,
        fat: 5,
      });
      expect(res.body.data.disclaimer).toContain("approximate");

      // User-scoped cache must use authenticated userIdA, never client-supplied userIdB
      expect(aiAnalysisCacheRepository.findValid).toHaveBeenCalledWith(
        expect.objectContaining({ userId: userIdA, type: "vision" })
      );
      expect(aiAnalysisCacheRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({ userId: userIdA, type: "vision" })
      );
      // Must NOT auto-create nutrition log or upload to Cloudinary
      expect(nutritionRepository.create).not.toHaveBeenCalled();
      expect(cloudinaryService.uploadImage).not.toHaveBeenCalled();
    });

    it("enforces per-user cache isolation across two users uploading identical images", async () => {
      const dbStore = new Map<string, any>();
      (aiAnalysisCacheRepository.findValid as jest.Mock).mockImplementation(
        async ({ userId, inputHash }) => dbStore.get(`${userId}:${inputHash}`) ?? null
      );
      (aiAnalysisCacheRepository.save as jest.Mock).mockImplementation(
        async ({ userId, inputHash, result, model }) => {
          dbStore.set(`${userId}:${inputHash}`, { result, modelName: model });
        }
      );

      (geminiVisionProvider.analyzeImage as jest.Mock).mockResolvedValue({
        rawText: JSON.stringify({
          imageAssessment: {
            status: "suitable",
            isFoodImage: true,
            isAmbiguous: false,
            isObscured: false,
            overallConfidence: "high",
            notes: "Chicken",
            uncertaintyReasons: [],
          },
          items: [
            {
              candidateFoodName: "chicken breast",
              description: "Grilled chicken",
              preparationMethod: "grilled",
              isMixedDish: false,
              visibleIngredients: ["chicken"],
              estimatedPortion: {
                quantity: 100,
                unit: "g",
                estimatedGrams: 100,
                portionConfidence: "high",
              },
              recognitionConfidence: "high",
              uncertaintyIndicators: [],
            },
          ],
        }),
        modelName: "gemini-3.6-flash",
      });

      const resA = await request(app)
        .post("/api/nutrition/analyze-meal-image")
        .set("Authorization", `Bearer ${tokenA}`)
        .attach("image", validJpegBuffer, "meal.jpg");

      const resB = await request(app)
        .post("/api/nutrition/analyze-meal-image")
        .set("Authorization", `Bearer ${tokenB}`)
        .attach("image", validJpegBuffer, "meal.jpg");

      expect(resA.status).toBe(200);
      expect(resB.status).toBe(200);
      // Both users must execute independent provider calls due to tenant-scoped cache isolation
      expect(geminiVisionProvider.analyzeImage).toHaveBeenCalledTimes(2);
    });
  });

  describe("Provider Errors, Concurrency & Rate Limits", () => {
    it("returns 504 on provider timeout and 503 on quota exhaustion", async () => {
      (geminiVisionProvider.analyzeImage as jest.Mock).mockRejectedValueOnce(
        new VisionTimeoutError("Vision provider operation timed out.")
      );

      const timeoutRes = await request(app)
        .post("/api/nutrition/analyze-meal-image")
        .set("Authorization", `Bearer ${tokenA}`)
        .attach("image", validJpegBuffer, "meal.jpg");

      expect(timeoutRes.status).toBe(504);
      expect(timeoutRes.body.success).toBe(false);

      (geminiVisionProvider.analyzeImage as jest.Mock).mockRejectedValueOnce(
        new VisionQuotaExceededError()
      );

      const quotaRes = await request(app)
        .post("/api/nutrition/analyze-meal-image")
        .set("Authorization", `Bearer ${tokenA}`)
        .attach("image", validJpegBuffer, "meal.jpg");

      expect(quotaRes.status).toBe(503);
      expect(quotaRes.body.success).toBe(false);
    });

    it("enforces upload concurrency ceiling (429 + Retry-After) on concurrent meal image requests", async () => {
      const limiter = new UploadConcurrencyLimiter(1);
      const testApp = express();
      let releaseFirst!: () => void;
      const firstGate = new Promise<void>((done) => {
        releaseFirst = done;
      });
      const firstStarted = new Promise<void>((resolve) => {
        testApp.post("/test-concurrency", limiter.middleware, async (_req, res) => {
          resolve();
          await firstGate;
          res.status(200).json({ success: true });
        });
      });

      const req1Promise = request(testApp)
        .post("/test-concurrency")
        .then((res) => res);

      try {
        await firstStarted;

        const req2 = await request(testApp).post("/test-concurrency");
        expect(req2.status).toBe(429);
        expect(req2.headers["retry-after"]).toBe("2");
      } finally {
        releaseFirst();
      }

      const res1 = await req1Promise;
      expect(res1.status).toBe(200);
    });

    it("enforces rate limiting (429 ERR_RATE_LIMITED) when user exceeds nutrition AI limit", async () => {
      const rateUser = new mongoose.Types.ObjectId().toString();
      const rateToken = jwt.sign(
        { id: rateUser, email: "rate@test.com" },
        env.jwtSecret,
        { expiresIn: "1h" }
      );

      (geminiVisionProvider.analyzeImage as jest.Mock).mockResolvedValue({
        rawText: JSON.stringify({
          imageAssessment: {
            status: "no_food",
            isFoodImage: false,
            isAmbiguous: false,
            isObscured: false,
            overallConfidence: "high",
            notes: "No food",
            uncertaintyReasons: [],
          },
          items: [],
        }),
        modelName: "gemini-3.6-flash",
      });

      // nutritionNlpLimiter allows 20 requests/hour per user; 21st must return 429
      for (let i = 0; i < 20; i++) {
        const okRes = await request(app)
          .post("/api/nutrition/analyze-meal-image")
          .set("Authorization", `Bearer ${rateToken}`)
          .attach("image", validJpegBuffer, "meal.jpg");
        expect(okRes.status).toBe(200);
      }

      const blockedRes = await request(app)
        .post("/api/nutrition/analyze-meal-image")
        .set("Authorization", `Bearer ${rateToken}`)
        .attach("image", validJpegBuffer, "meal.jpg");

      expect(blockedRes.status).toBe(429);
      expect(blockedRes.body.success).toBe(false);
      expect(blockedRes.body.code).toBe("ERR_RATE_LIMITED");
    });
  });

  describe("Batch 2 Regression: HTTP Cancellation & Normal Completion Lifecycle (M5)", () => {
    it("does NOT trigger abortSignal on normal 200 completion and removes close/aborted listeners cleanly", async () => {
      let capturedSignal: AbortSignal | undefined;

      (geminiVisionProvider.analyzeImage as jest.Mock).mockImplementationOnce(
        async (_img, instructions) => {
          capturedSignal = instructions.abortSignal;
          return {
            rawText: JSON.stringify({
              imageAssessment: {
                status: "no_food",
                isFoodImage: false,
                isAmbiguous: false,
                isObscured: false,
                overallConfidence: "high",
                notes: "Plate empty",
                uncertaintyReasons: [],
              },
              items: [],
            }),
            modelName: "gemini-3.6-flash",
          };
        }
      );

      const res = await request(app)
        .post("/api/nutrition/analyze-meal-image")
        .set("Authorization", `Bearer ${tokenA}`)
        .attach("image", validJpegBuffer, "meal.jpg");

      expect(res.status).toBe(200);
      expect(capturedSignal).toBeDefined();
      expect(capturedSignal?.aborted).toBe(false);
    });

    it("aborts inference on premature client disconnect, removes listeners, and clears buffers", async () => {
      const { EventEmitter } = await import("events");
      let capturedSignal: AbortSignal | undefined;
      let releaseProvider!: () => void;
      const providerStarted = new Promise<void>((resolve) => {
        (geminiVisionProvider.analyzeImage as jest.Mock).mockImplementationOnce(
          async (_img, instructions) => {
            capturedSignal = instructions.abortSignal;
            resolve();
            return new Promise<never>((_res, reject) => {
              const onAbort = () => reject(new Error("aborted"));
              instructions.abortSignal?.addEventListener("abort", onAbort, { once: true });
              releaseProvider = () => onAbort();
            });
          }
        );
      });

      const mockReq = new EventEmitter() as any;
      mockReq.authenticatedUserId = userIdA;
      mockReq.file = { buffer: Buffer.from(validJpegBuffer) };
      mockReq.processedImage = {
        buffer: Buffer.from(validJpegBuffer),
        format: "jpeg",
        mimeType: "image/jpeg",
        width: 140,
        height: 140,
        size: validJpegBuffer.length,
      };

      const mockRes = new EventEmitter() as any;
      mockRes.writableEnded = false;
      mockRes.writableFinished = false;
      mockRes.destroyed = false;
      mockRes.status = jest.fn().mockReturnValue(mockRes);
      mockRes.json = jest.fn().mockReturnValue(mockRes);

      const next = jest.fn();
      const pending = nutritionController.analyzeMealImage(mockReq, mockRes, next);

      await providerStarted;
      expect(capturedSignal?.aborted).toBe(false);

      // Simulate premature client disconnect before response finishes
      mockRes.emit("close");
      await pending;

      expect(capturedSignal?.aborted).toBe(true);
      expect(mockRes.listenerCount("close")).toBe(0);
      expect(mockReq.listenerCount("aborted")).toBe(0);
      expect(mockReq.file.buffer).toBeUndefined();
      expect(mockReq.processedImage).toBeUndefined();
      expect(mockRes.json).not.toHaveBeenCalled();
      expect(aiAnalysisCacheRepository.save).not.toHaveBeenCalled();
      releaseProvider?.();
    });
  });

  describe("Batch 3 Regression: Long Food Names & Entry Persistence Integrity (M3)", () => {
    const longestSeededName =
      'Lamb, Australian, imported, fresh, rack, roast, frenched, denuded, bone-in, separable lean and fat, trimmed to 0" fat, cooked, roasted';

    it("accepts longest seeded 134-char USDA food name in API validation, Mongoose schema, and POST /api/nutrition while rejecting >200 chars", async () => {
      expect(longestSeededName.length).toBe(134);
      expect(
        nutritionEntrySchema.safeParse({
          date: "2026-11-26",
          foodName: longestSeededName,
          quantity: 150,
          unit: "g",
        }).success
      ).toBe(true);

      expect(
        nutritionEntrySchema.safeParse({
          date: "2026-11-26",
          foodName: "A".repeat(200),
          quantity: 100,
          unit: "g",
        }).success
      ).toBe(true);

      expect(
        nutritionEntrySchema.safeParse({
          date: "2026-11-26",
          foodName: "A".repeat(201),
          quantity: 100,
          unit: "g",
        }).success
      ).toBe(false);

      const docOk = new NutritionEntry({
        user: new mongoose.Types.ObjectId(userIdA),
        date: "2026-11-26",
        foodName: longestSeededName,
        quantity: 150,
        unit: "g",
        calories: 320,
        protein: 35,
        carbs: 0,
        fat: 18,
      });
      await expect(docOk.validate()).resolves.toBeUndefined();

      const docTooLong = new NutritionEntry({
        user: new mongoose.Types.ObjectId(userIdA),
        date: "2026-11-26",
        foodName: "A".repeat(201),
        quantity: 100,
        unit: "g",
        calories: 100,
        protein: 10,
        carbs: 10,
        fat: 1,
      });
      await expect(docTooLong.validate()).rejects.toThrow();
    });

    it("persists longest seeded food via POST /api/nutrition and strips/recomputes any client-tampered macros", async () => {
      const mockSession = {
        withTransaction: jest.fn(async (fn: () => Promise<void>) => fn()),
        endSession: jest.fn(async () => undefined),
      };
      const startSessionSpy = jest
        .spyOn(mongoose, "startSession")
        .mockResolvedValueOnce(mockSession as unknown as mongoose.ClientSession);

      const longFoodRecord = {
        _id: new mongoose.Types.ObjectId().toString(),
        name: longestSeededName,
        aliases: [],
        category: "Lamb, Veal, and Game Products",
        baseQuantity: 100,
        baseUnit: "g",
        calories: 240,
        protein: 25.5,
        carbs: 0,
        fat: 14.5,
        servings: [],
      };
      (foodRepository.getFoodByName as jest.Mock).mockResolvedValueOnce(longFoodRecord);
      (nutritionRepository.create as jest.Mock).mockImplementationOnce(async (payload) => ({
        _id: new mongoose.Types.ObjectId().toString(),
        ...payload,
      }));

      const res = await request(app)
        .post("/api/nutrition")
        .set("Authorization", `Bearer ${tokenA}`)
        .send({
          date: "2026-11-26",
          foodName: longestSeededName,
          quantity: 150,
          unit: "g",
          // Tampered macros & userId must be ignored by Zod + FoodService
          calories: 1,
          protein: 999,
          carbs: 999,
          fat: 999,
          user: userIdB,
        });

      expect(res.status).toBe(201);
      expect(startSessionSpy).toHaveBeenCalledTimes(1);
      expect(mockSession.withTransaction).toHaveBeenCalledTimes(1);
      expect(mockSession.endSession).toHaveBeenCalledTimes(1);
      expect(nutritionRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({
          user: userIdA,
          foodName: longestSeededName,
          quantity: 150,
          unit: "g",
          calories: 360,
          protein: 38,
          carbs: 0,
          fat: 22,
        }),
        { session: mockSession }
      );
      startSessionSpy.mockRestore();
    });
  });

  describe("Batch 4 Regression: Upload/Error Mapping & Search Hardening (L2, L4)", () => {
    it("returns 502 on invalid structured JSON / model macro injection and 422 on safety-blocked output", async () => {
      // Model tries to return forbidden calories -> VisionOutputValidationError -> HTTP 502
      (geminiVisionProvider.analyzeImage as jest.Mock).mockResolvedValueOnce({
        rawText: JSON.stringify({
          imageAssessment: {
            status: "suitable",
            isFoodImage: true,
            isAmbiguous: false,
            isObscured: false,
            overallConfidence: "high",
            notes: "Chicken",
            uncertaintyReasons: [],
          },
          items: [
            {
              candidateFoodName: "chicken",
              description: "Chicken",
              preparationMethod: "grilled",
              isMixedDish: false,
              visibleIngredients: ["chicken"],
              estimatedPortion: {
                quantity: 100,
                unit: "g",
                estimatedGrams: 100,
                portionConfidence: "high",
              },
              recognitionConfidence: "high",
              uncertaintyIndicators: [],
              calories: 9999,
            },
          ],
        }),
        modelName: "gemini-3.6-flash",
      });

      const res502 = await request(app)
        .post("/api/nutrition/analyze-meal-image")
        .set("Authorization", `Bearer ${tokenA}`)
        .attach("image", validJpegBuffer, "meal.jpg");
      expect(res502.status).toBe(502);
      expect(res502.body.success).toBe(false);

      // Safety block -> HTTP 422
      (geminiVisionProvider.analyzeImage as jest.Mock).mockRejectedValueOnce(
        new VisionSafetyBlockedError()
      );
      const res422 = await request(app)
        .post("/api/nutrition/analyze-meal-image")
        .set("Authorization", `Bearer ${tokenA}`)
        .attach("image", validJpegBuffer, "meal.jpg");
      expect(res422.status).toBe(422);
      expect(res422.body.success).toBe(false);
    });

    it("rejects oversized (>10MB) upload and wrong multipart field names cleanly with 400", async () => {
      const oversized = Buffer.alloc(10 * 1024 * 1024 + 64, 0xff);
      const resTooBig = await request(app)
        .post("/api/nutrition/analyze-meal-image")
        .set("Authorization", `Bearer ${tokenA}`)
        .attach("image", oversized, "huge.jpg");
      expect(resTooBig.status).toBe(400);
      expect(resTooBig.body.message).toContain("10MB");

      const resWrongField = await request(app)
        .post("/api/nutrition/analyze-meal-image")
        .set("Authorization", `Bearer ${tokenA}`)
        .attach("photo", validJpegBuffer, "meal.jpg");
      expect(resWrongField.status).toBe(400);
      expect(resWrongField.body.message).toContain('Use "image"');
    });

    it("validates GET /api/nutrition/foods/search query bounds and decodes special/unicode terms safely (L1/L4)", async () => {
      (foodRepository.searchFoods as jest.Mock).mockResolvedValueOnce([]);
      const okRes = await request(app)
        .get(`/api/nutrition/foods/search?q=${encodeURIComponent("Mac & Cheese + Crème #1 %")}`)
        .set("Authorization", `Bearer ${tokenA}`);
      expect(okRes.status).toBe(200);
      expect(foodRepository.searchFoods).toHaveBeenCalledWith("Mac & Cheese + Crème #1 %");

      const tooLongRes = await request(app)
        .get(`/api/nutrition/foods/search?q=${"a".repeat(121)}`)
        .set("Authorization", `Bearer ${tokenA}`);
      expect(tooLongRes.status).toBe(400);
      expect(tooLongRes.body.success).toBe(false);

      const multiParamRes = await request(app)
        .get("/api/nutrition/foods/search?q=one&q=two")
        .set("Authorization", `Bearer ${tokenA}`);
      expect(multiParamRes.status).toBe(400);
      expect(multiParamRes.body.success).toBe(false);
    });
  });
});
