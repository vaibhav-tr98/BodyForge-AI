import sharp from "sharp";
import { VisionService } from "../vision.service";
import { IVisionProvider } from "../visionProvider.interface";
import { ALLOWED_GEMINI_VISION_MODELS } from "../geminiVision.provider";
import {
  FOOD_RECOGNITION_TASK,
  FOOD_RECOGNITION_CACHE_TTL_SECONDS,
  createFoodRecognitionTask,
} from "../../prompts/foodRecognition.prompt";
import { FoodRecognitionOutputSchema } from "../../../types/foodRecognition.types";
import {
  VisionOutputValidationError,
  VisionQuotaExceededError,
  VisionTaskError,
  VisionTimeoutError,
  VisionUnavailableError,
} from "../vision.errors";
import { SanitizedImageInput } from "../vision.types";
import { aiAnalysisCacheRepository } from "../../../repositories/aiAnalysisCache.repository";

jest.mock("../../../repositories/aiAnalysisCache.repository");

describe("Food Recognition Domain Contract & VisionService Integration (M4.2.4)", () => {
  const userId = "507f1f77bcf86cd799439011";
  let validJpegBuffer: Buffer;
  let sanitizedImage: SanitizedImageInput;
  let mockProvider: jest.Mocked<IVisionProvider>;
  let visionService: VisionService;

  beforeAll(async () => {
    validJpegBuffer = await sharp({
      create: {
        width: 120,
        height: 90,
        channels: 3,
        background: { r: 180, g: 120, b: 60 },
      },
    })
      .jpeg()
      .toBuffer();

    sanitizedImage = {
      buffer: validJpegBuffer,
      mimeType: "image/jpeg",
      width: 120,
      height: 90,
      sizeBytes: validJpegBuffer.length,
    };
  });

  beforeEach(() => {
    jest.clearAllMocks();
    (aiAnalysisCacheRepository.findValid as jest.Mock).mockResolvedValue(null);
    (aiAnalysisCacheRepository.save as jest.Mock).mockResolvedValue({});

    mockProvider = {
      name: "mock-gemini",
      defaultModel: "gemini-3.6-flash",
      allowedModels: ALLOWED_GEMINI_VISION_MODELS,
      analyzeImage: jest.fn(),
    };
    visionService = new VisionService(mockProvider);
  });

  describe("Task Policy & Cache Contract", () => {
    it("configures FOOD_RECOGNITION_TASK with explicit user scope and deliberate 15-minute cache TTL", () => {
      expect(FOOD_RECOGNITION_TASK.id).toBe("food-image-recognition");
      expect(FOOD_RECOGNITION_TASK.version).toBe("1.0.0");
      expect(FOOD_RECOGNITION_TASK.cacheScope).toBe("user");
      expect(FOOD_RECOGNITION_TASK.options?.cacheTtlSeconds).toBe(900);
      expect(FOOD_RECOGNITION_CACHE_TTL_SECONDS).toBe(900);
    });

    it("rejects task execution when userId is missing", async () => {
      await expect(
        visionService.analyze(sanitizedImage, FOOD_RECOGNITION_TASK)
      ).rejects.toThrow(VisionTaskError);
      expect(mockProvider.analyzeImage).not.toHaveBeenCalled();
    });
  });

  describe("Recognition Variants", () => {
    it("validates a single food recognition output", async () => {
      const payload = {
        imageAssessment: {
          status: "suitable",
          isFoodImage: true,
          isAmbiguous: false,
          isObscured: false,
          overallConfidence: "high",
          notes: "Clear overhead photo of grilled chicken breast.",
          uncertaintyReasons: [],
        },
        items: [
          {
            candidateFoodName: "chicken breast",
            description: "Sliced grilled boneless skinless chicken breast",
            preparationMethod: "grilled",
            isMixedDish: false,
            visibleIngredients: ["chicken breast", "black pepper"],
            estimatedPortion: {
              quantity: 150,
              unit: "g",
              estimatedGrams: 150,
              portionConfidence: "medium",
            },
            recognitionConfidence: "high",
            uncertaintyIndicators: ["Thickness estimated visually"],
          },
        ],
      };

      mockProvider.analyzeImage.mockResolvedValueOnce({
        rawText: JSON.stringify(payload),
        modelName: "gemini-3.6-flash",
        finishReason: "STOP",
      });

      const task = createFoodRecognitionTask(userId);
      const result = await visionService.analyze(sanitizedImage, task);

      expect(result.data.items).toHaveLength(1);
      expect(result.data.items[0].candidateFoodName).toBe("chicken breast");
      expect(result.data.items[0].estimatedPortion.quantity).toBe(150);
    });

    it("validates multiple foods plated together", async () => {
      const payload = {
        imageAssessment: {
          status: "suitable",
          isFoodImage: true,
          isAmbiguous: false,
          isObscured: false,
          overallConfidence: "high",
          notes: "Plate with two boiled eggs, banana, and roti.",
          uncertaintyReasons: [],
        },
        items: [
          {
            candidateFoodName: "boiled egg",
            description: "Two peeled hard-boiled whole eggs",
            preparationMethod: "boiled",
            isMixedDish: false,
            visibleIngredients: ["egg"],
            estimatedPortion: {
              quantity: 2,
              unit: "piece",
              estimatedGrams: 100,
              portionConfidence: "high",
            },
            recognitionConfidence: "high",
            uncertaintyIndicators: [],
          },
          {
            candidateFoodName: "roti",
            description: "Two whole wheat rotis",
            preparationMethod: "cooked",
            isMixedDish: false,
            visibleIngredients: ["whole wheat flatbread"],
            estimatedPortion: {
              quantity: 2,
              unit: "piece",
              estimatedGrams: 80,
              portionConfidence: "medium",
            },
            recognitionConfidence: "high",
            uncertaintyIndicators: [],
          },
        ],
      };

      mockProvider.analyzeImage.mockResolvedValueOnce({
        rawText: JSON.stringify(payload),
        modelName: "gemini-3.6-flash",
      });

      const result = await visionService.analyze(
        sanitizedImage,
        createFoodRecognitionTask(userId)
      );

      expect(result.data.items).toHaveLength(2);
      expect(result.data.items.every((i) => !i.isMixedDish)).toBe(true);
    });

    it("distinguishes mixed dishes with visible ingredients", async () => {
      const payload = {
        imageAssessment: {
          status: "ambiguous",
          isFoodImage: true,
          isAmbiguous: true,
          isObscured: false,
          overallConfidence: "medium",
          notes: "Composite curry bowl; oil/ghee content is not directly observable.",
          uncertaintyReasons: ["Hidden cooking oil and deep bowl depth"],
        },
        items: [
          {
            candidateFoodName: "paneer curry",
            description: "Bowl of paneer cubes in spiced tomato gravy",
            preparationMethod: "curried",
            isMixedDish: true,
            visibleIngredients: ["paneer", "tomato gravy", "coriander"],
            estimatedPortion: {
              quantity: null,
              unit: "serving",
              estimatedGrams: 220,
              portionConfidence: "low",
            },
            recognitionConfidence: "medium",
            uncertaintyIndicators: ["Bowl depth obscures exact paneer-to-gravy ratio"],
          },
        ],
      };

      mockProvider.analyzeImage.mockResolvedValueOnce({
        rawText: JSON.stringify(payload),
        modelName: "gemini-3.6-flash",
      });

      const result = await visionService.analyze(
        sanitizedImage,
        createFoodRecognitionTask(userId)
      );

      expect(result.data.items[0].isMixedDish).toBe(true);
      expect(result.data.items[0].visibleIngredients).toContain("paneer");
      expect(result.data.imageAssessment.isAmbiguous).toBe(true);
    });

    it("handles unrecognizable / non-food images explicitly", async () => {
      const payload = {
        imageAssessment: {
          status: "no_food",
          isFoodImage: false,
          isAmbiguous: false,
          isObscured: false,
          overallConfidence: "high",
          notes: "Image depicts an office desk without any food or beverages.",
          uncertaintyReasons: [],
        },
        items: [],
      };

      mockProvider.analyzeImage.mockResolvedValueOnce({
        rawText: JSON.stringify(payload),
        modelName: "gemini-3.6-flash",
      });

      const result = await visionService.analyze(
        sanitizedImage,
        createFoodRecognitionTask(userId)
      );

      expect(result.data.imageAssessment.status).toBe("no_food");
      expect(result.data.imageAssessment.isFoodImage).toBe(false);
      expect(result.data.items).toEqual([]);
    });

    it("handles obscured / ambiguous images and uncertain portion estimates without inventing weights", async () => {
      const payload = {
        imageAssessment: {
          status: "unsuitable",
          isFoodImage: true,
          isAmbiguous: true,
          isObscured: true,
          overallConfidence: "uncertain",
          notes: "Photo is heavily motion-blurred and partially covered by foil.",
          uncertaintyReasons: ["Motion blur", "Foil occlusion"],
        },
        items: [
          {
            candidateFoodName: "rice dish",
            description: "Partially covered container appearing to contain cooked rice",
            preparationMethod: "unknown",
            isMixedDish: true,
            visibleIngredients: ["rice"],
            estimatedPortion: {
              quantity: null,
              unit: "unknown",
              estimatedGrams: null,
              portionConfidence: "unavailable",
            },
            recognitionConfidence: "uncertain",
            uncertaintyIndicators: ["Container depth and contents obscured"],
          },
        ],
      };

      mockProvider.analyzeImage.mockResolvedValueOnce({
        rawText: JSON.stringify(payload),
        modelName: "gemini-3.6-flash",
      });

      const result = await visionService.analyze(
        sanitizedImage,
        createFoodRecognitionTask(userId)
      );

      expect(result.data.imageAssessment.isObscured).toBe(true);
      expect(result.data.items[0].estimatedPortion.quantity).toBeNull();
      expect(result.data.items[0].estimatedPortion.estimatedGrams).toBeNull();
      expect(result.data.items[0].estimatedPortion.portionConfidence).toBe("unavailable");
    });

    it("rejects unexpected fields such as model-supplied calories or macros via strict schema", async () => {
      const payloadWithMacros = {
        imageAssessment: {
          status: "suitable",
          isFoodImage: true,
          isAmbiguous: false,
          isObscured: false,
          overallConfidence: "high",
          notes: "Apple",
          uncertaintyReasons: [],
        },
        items: [
          {
            candidateFoodName: "apple",
            description: "Whole red apple",
            preparationMethod: "raw",
            isMixedDish: false,
            visibleIngredients: ["apple"],
            estimatedPortion: {
              quantity: 1,
              unit: "piece",
              estimatedGrams: 180,
              portionConfidence: "high",
            },
            recognitionConfidence: "high",
            uncertaintyIndicators: [],
            calories: 95, // MUST be rejected by strict schema!
            protein: 0.5,
          },
        ],
      };

      expect(FoodRecognitionOutputSchema.safeParse(payloadWithMacros).success).toBe(false);

      mockProvider.analyzeImage.mockResolvedValueOnce({
        rawText: JSON.stringify(payloadWithMacros),
        modelName: "gemini-3.6-flash",
      });

      await expect(
        visionService.analyze(sanitizedImage, createFoodRecognitionTask(userId))
      ).rejects.toThrow(VisionOutputValidationError);
    });

    it("rejects malformed JSON output from Gemini", async () => {
      mockProvider.analyzeImage.mockResolvedValueOnce({
        rawText: "{not valid json",
        modelName: "gemini-3.6-flash",
      });

      await expect(
        visionService.analyze(sanitizedImage, createFoodRecognitionTask(userId))
      ).rejects.toThrow(VisionOutputValidationError);
    });

    it("rejects unsupported model overrides and surfaces provider quota/timeout/unavailable errors", async () => {
      const task = createFoodRecognitionTask(userId);
      await expect(
        visionService.analyze(sanitizedImage, {
          ...task,
          options: { ...task.options, model: "gemini-1.5-flash" },
        })
      ).rejects.toThrow(VisionTaskError);

      mockProvider.analyzeImage.mockRejectedValueOnce(new VisionQuotaExceededError());
      await expect(
        visionService.analyze(sanitizedImage, createFoodRecognitionTask(userId))
      ).rejects.toThrow(VisionQuotaExceededError);

      mockProvider.analyzeImage.mockRejectedValueOnce(new VisionTimeoutError());
      await expect(
        visionService.analyze(sanitizedImage, createFoodRecognitionTask(userId))
      ).rejects.toThrow(VisionTimeoutError);

      mockProvider.analyzeImage.mockRejectedValueOnce(new VisionUnavailableError());
      await expect(
        visionService.analyze(sanitizedImage, createFoodRecognitionTask(userId))
      ).rejects.toThrow(VisionUnavailableError);
    });
  });
});
