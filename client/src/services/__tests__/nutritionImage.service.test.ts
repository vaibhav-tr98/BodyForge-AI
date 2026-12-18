import { analyzeLog, analyzeMealImage, searchFoods } from "../nutrition.service";
import { api } from "../api";
import type { AnalyzeLogResponse } from "../../types";

jest.mock("../api", () => ({
  api: {
    get: jest.fn(),
    post: jest.fn(),
    patch: jest.fn(),
    delete: jest.fn(),
  },
  getErrorMessage: jest.fn((err: unknown) => {
    if (err instanceof Error) return err.message;
    if (typeof err === "object" && err !== null && "message" in err) {
      const msg = (err as { message?: unknown }).message;
      if (typeof msg === "string" && msg) return msg;
    }
    return "An unexpected error occurred";
  }),
}));

describe("Nutrition Service - analyzeMealImage (M4.2.4)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("submits multipart FormData with image field, automatic boundary (no forced Content-Type), AbortSignal, and 55s timeout", async () => {
    const mockAnalysis = {
      status: "matched",
      imageAssessment: {
        status: "suitable",
        isFoodImage: true,
        isAmbiguous: false,
        isObscured: false,
        overallConfidence: "high",
        notes: "Meal",
        uncertaintyReasons: [],
      },
      proposals: [],
      summary: {
        totalCalories: 0,
        totalProtein: 0,
        totalCarbs: 0,
        totalFat: 0,
        itemCount: 0,
        matchedCount: 0,
        reviewRequiredCount: 0,
      },
      disclaimer: "Approximate",
      metadata: {
        taskId: "food-image-recognition",
        taskVersion: "1.0.0",
        modelName: "gemini-3.6-flash",
        cached: false,
        latencyMs: 300,
      },
    };

    (api.post as jest.Mock).mockResolvedValueOnce({
      data: { success: true, data: mockAnalysis },
    });

    const controller = new AbortController();
    const fileBlob = new Blob(["jpeg-bytes"], { type: "image/jpeg" });

    const result = await analyzeMealImage(fileBlob, { signal: controller.signal });

    expect(result).toEqual(mockAnalysis);
    expect(api.post).toHaveBeenCalledWith(
      "/api/nutrition/analyze-meal-image",
      expect.any(FormData),
      expect.objectContaining({
        signal: controller.signal,
        timeout: 55000,
      })
    );
    const callConfig = (api.post as jest.Mock).mock.calls[0][2];
    expect(callConfig.headers).toBeUndefined();
  });

  it("normalizes extensionless mobile filenames to valid extensions matching MIME type", async () => {
    (api.post as jest.Mock).mockResolvedValueOnce({
      data: { success: true, data: { status: "no_food", proposals: [] } },
    });

    const extensionlessFile = new File(["png-bytes"], "1000012345", { type: "image/png" });
    await analyzeMealImage(extensionlessFile);

    const formData = (api.post as jest.Mock).mock.calls[0][1] as FormData;
    const uploaded = formData.get("image") as File;
    expect(uploaded.name).toBe("meal.png");
  });

  it("throws descriptive error when API responds with success=false", async () => {
    (api.post as jest.Mock).mockResolvedValueOnce({
      data: { success: false, message: "Invalid image format" },
    });

    const fileBlob = new Blob(["bad"], { type: "image/jpeg" });
    await expect(analyzeMealImage(fileBlob)).rejects.toThrow("Invalid image format");
  });

  it("URL-encodes special characters and unicode in searchFoods queries (L1)", async () => {
    const queries = [
      "Mac & Cheese",
      "Vitamin C++",
      "50% #1 Special",
      "Crème Brûlée पराठा",
    ];

    for (const q of queries) {
      (api.get as jest.Mock).mockResolvedValueOnce({
        data: { success: true, data: [] },
      });
      await searchFoods(q);
      expect(api.get).toHaveBeenLastCalledWith(
        `/api/nutrition/foods/search?q=${encodeURIComponent(q)}`
      );
    }
  });

  it("posts text to /api/nutrition/analyze-log and returns typed AnalyzeLogResponse matching backend contract", async () => {
    const mockLogResponse: AnalyzeLogResponse = {
      proposals: [
        {
          extractedFood: "boiled eggs",
          quantity: 2,
          unit: "piece",
          candidates: [
            {
              food: {
                _id: "food-egg-1",
                name: "Egg, whole, cooked, hard-boiled",
              },
              preview: {
                calories: 155,
                protein: 12.6,
                carbs: 1.1,
                fat: 10.6,
              },
            },
          ],
          selectedCandidateId: "food-egg-1",
          requiresReview: false,
          status: "matched",
        },
      ],
    };

    (api.post as jest.Mock).mockResolvedValueOnce({
      data: { success: true, data: mockLogResponse },
    });

    const result: AnalyzeLogResponse = await analyzeLog("2 boiled eggs");

    expect(api.post).toHaveBeenCalledWith(
      "/api/nutrition/analyze-log",
      {
        text: "2 boiled eggs",
      },
      { timeout: 45000 }
    );
    expect(result).toEqual(mockLogResponse);
  });
});
