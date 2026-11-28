import { foodRecognitionMatchingService } from "../foodRecognitionMatching.service";
import { foodService } from "../food.service";
import { foodRepository } from "../../repositories/food.repository";
import { FoodRecognitionOutput } from "../../types/foodRecognition.types";
import { VisionAnalysisMetadata } from "../vision/vision.types";

jest.mock("../../repositories/food.repository", () => ({
  foodRepository: {
    searchFoods: jest.fn(),
    getFoodByName: jest.fn(),
  },
}));

describe("FoodRecognitionMatchingService (M4.2.4)", () => {
  const baseMetadata: VisionAnalysisMetadata = {
    taskId: "food-image-recognition",
    taskVersion: "1.0.0",
    modelName: "gemini-3.6-flash",
    cacheScope: "user",
    cached: false,
    latencyMs: 420,
    imageHash: "abc123",
    imageDimensions: { width: 800, height: 600 },
    mimeType: "image/jpeg",
    sizeBytes: 12345,
  };

  const mockRoti = {
    _id: "food-roti",
    name: "Roti",
    aliases: ["chapati", "phulka"],
    category: "Cereals & Grains",
    baseQuantity: 100,
    baseUnit: "g",
    calories: 260,
    protein: 7.5,
    carbs: 55,
    fat: 1,
    servings: [{ unit: "piece", quantity: 1, equivalent: 40 }],
  };

  const mockChickenGrilled = {
    _id: "food-chicken-grilled",
    name: "Chicken, breast, grilled",
    aliases: ["grilled chicken breast"],
    category: "Poultry",
    baseQuantity: 100,
    baseUnit: "g",
    calories: 165,
    protein: 31,
    carbs: 0,
    fat: 3.6,
    servings: [],
  };

  const mockChickenFried = {
    _id: "food-chicken-fried",
    name: "Chicken, breast, fried",
    aliases: ["fried chicken breast"],
    category: "Poultry",
    baseQuantity: 100,
    baseUnit: "g",
    calories: 245,
    protein: 27,
    carbs: 8,
    fat: 11,
    servings: [],
  };

  const mockWhey = {
    _id: "food-whey",
    name: "Beverages, Whey protein powder isolate",
    aliases: ["whey protein"],
    category: "Beverages",
    baseQuantity: 100,
    baseUnit: "g",
    calories: 359,
    protein: 58.14,
    carbs: 29.07,
    fat: 1.16,
    servings: [],
  };

  const makeRecognition = (
    items: FoodRecognitionOutput["items"],
    status: FoodRecognitionOutput["imageAssessment"]["status"] = "suitable"
  ): FoodRecognitionOutput => ({
    imageAssessment: {
      status,
      isFoodImage: status !== "no_food",
      isAmbiguous: status === "ambiguous",
      isObscured: false,
      overallConfidence: "high",
      notes: "Meal analysis",
      uncertaintyReasons: [],
    },
    items,
  });

  beforeEach(() => {
    jest.clearAllMocks();
    (foodRepository.getFoodByName as jest.Mock).mockImplementation(async (name: string) => {
      return [mockRoti, mockChickenGrilled, mockChickenFried, mockWhey].find(
        (f) => f.name.toLowerCase() === name.toLowerCase()
      ) || null;
    });
  });

  it("resolves an exact food match and computes deterministic serving-based macros via FoodService", async () => {
    const calcSpy = jest.spyOn(foodService, "calculateMacros");
    (foodRepository.searchFoods as jest.Mock).mockResolvedValue([mockRoti]);

    const recognition = makeRecognition([
      {
        candidateFoodName: "Roti",
        description: "Two cooked whole wheat rotis",
        preparationMethod: "cooked",
        isMixedDish: false,
        visibleIngredients: ["whole wheat"],
        estimatedPortion: {
          quantity: 2,
          unit: "piece",
          estimatedGrams: 80,
          portionConfidence: "high",
        },
        recognitionConfidence: "high",
        uncertaintyIndicators: [],
      },
    ]);

    const res = await foodRecognitionMatchingService.buildMealAnalysisResponse(
      recognition,
      baseMetadata
    );

    expect(res.status).toBe("matched");
    expect(res.proposals).toHaveLength(1);
    expect(res.proposals[0].status).toBe("matched");
    expect(res.proposals[0].selectedCandidateId).toBe("food-roti");
    expect(res.proposals[0].candidates[0].preview).toEqual({
      calories: 208,
      protein: 6,
      carbs: 44,
      fat: 1,
    });
    expect(res.summary.totalCalories).toBe(208);
    expect(calcSpy).toHaveBeenCalledWith("Roti", 2, "piece");
  });

  it("preserves user choice (selectedCandidateId = null) when multiple database entries are plausible", async () => {
    (foodRepository.searchFoods as jest.Mock).mockResolvedValue([
      mockChickenGrilled,
      mockChickenFried,
    ]);

    const recognition = makeRecognition([
      {
        candidateFoodName: "chicken breast",
        description: "Cooked chicken breast fillet",
        preparationMethod: "cooked",
        isMixedDish: false,
        visibleIngredients: ["chicken"],
        estimatedPortion: {
          quantity: 150,
          unit: "grams",
          estimatedGrams: 150,
          portionConfidence: "medium",
        },
        recognitionConfidence: "high",
        uncertaintyIndicators: [],
      },
    ]);

    const res = await foodRecognitionMatchingService.buildMealAnalysisResponse(
      recognition,
      baseMetadata
    );

    expect(res.status).toBe("ambiguous");
    expect(res.proposals[0].status).toBe("ambiguous");
    expect(res.proposals[0].requiresReview).toBe(true);
    expect(res.proposals[0].selectedCandidateId).toBeNull();
    expect(res.proposals[0].candidates).toHaveLength(2);
    // Neither candidate is silently logged in summary until user picks one
    expect(res.summary.matchedCount).toBe(0);
    expect(res.summary.totalCalories).toBe(0);
  });

  it("returns status 'not_found' when no plausible database match exists", async () => {
    (foodRepository.searchFoods as jest.Mock).mockResolvedValue([
      {
        _id: "unrelated-food",
        name: "Sparkling Mineral Water",
        aliases: [],
        baseQuantity: 100,
        baseUnit: "ml",
        calories: 0,
        protein: 0,
        carbs: 0,
        fat: 0,
      },
    ]);

    const recognition = makeRecognition([
      {
        candidateFoodName: "exotic truffled pastry",
        description: "Unknown bakery pastry",
        preparationMethod: "baked",
        isMixedDish: true,
        visibleIngredients: ["pastry"],
        estimatedPortion: {
          quantity: 1,
          unit: "piece",
          estimatedGrams: 90,
          portionConfidence: "low",
        },
        recognitionConfidence: "medium",
        uncertaintyIndicators: [],
      },
    ]);

    const res = await foodRecognitionMatchingService.buildMealAnalysisResponse(
      recognition,
      baseMetadata
    );

    expect(res.status).toBe("needs_review");
    expect(res.proposals[0].status).toBe("not_found");
    expect(res.proposals[0].candidates).toEqual([]);
    expect(res.proposals[0].selectedCandidateId).toBeNull();
    expect(res.proposals[0].requiresReview).toBe(true);
  });

  it("supports standard serving conversions and gram fallbacks when unit is incompatible", async () => {
    (foodRepository.searchFoods as jest.Mock).mockImplementation(async (q: string) => {
      if (q.includes("whey")) return [mockWhey];
      if (q.includes("chicken")) return [mockChickenGrilled];
      return [];
    });

    const recognition = makeRecognition([
      {
        candidateFoodName: "whey protein",
        description: "One scoop of whey protein",
        preparationMethod: "raw",
        isMixedDish: false,
        visibleIngredients: ["whey"],
        estimatedPortion: {
          quantity: 1,
          unit: "scoop",
          estimatedGrams: null,
          portionConfidence: "high",
        },
        recognitionConfidence: "high",
        uncertaintyIndicators: [],
      },
      {
        candidateFoodName: "grilled chicken breast",
        description: "Bowl portion of sliced chicken",
        preparationMethod: "grilled",
        isMixedDish: false,
        visibleIngredients: ["chicken"],
        estimatedPortion: {
          quantity: 1,
          unit: "bowl", // Not directly supported by Chicken Breast -> falls back to estimatedGrams
          estimatedGrams: 200,
          portionConfidence: "medium",
        },
        recognitionConfidence: "high",
        uncertaintyIndicators: [],
      },
    ]);

    const res = await foodRecognitionMatchingService.buildMealAnalysisResponse(
      recognition,
      baseMetadata
    );

    expect(res.proposals[0].candidates[0].preview).toEqual({
      calories: 108,
      protein: 17,
      carbs: 9,
      fat: 0,
    });
    expect(res.proposals[1].candidates[0].effectiveQuantity).toBe(200);
    expect(res.proposals[1].candidates[0].effectiveUnit).toBe("g");
    expect(res.proposals[1].candidates[0].preview).toEqual({
      calories: 330,
      protein: 62,
      carbs: 0,
      fat: 7,
    });
  });

  it("never uses model-generated macro values and exclusively uses FoodService.calculateMacros", async () => {
    const calcSpy = jest.spyOn(foodService, "calculateMacros");
    (foodRepository.searchFoods as jest.Mock).mockResolvedValue([mockChickenGrilled]);

    // Simulate an adversarial input trying to attach fake macros on the item object
    const adversarialItem = {
      candidateFoodName: "grilled chicken breast",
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
      calories: 9999,
      protein: 0,
      carbs: 999,
      fat: 999,
    } as any;

    const res = await foodRecognitionMatchingService.buildMealAnalysisResponse(
      makeRecognition([adversarialItem]),
      baseMetadata
    );

    expect(calcSpy).toHaveBeenCalledWith("Chicken, breast, grilled", 100, "g");
    expect(res.proposals[0].candidates[0].preview).toEqual({
      calories: 165,
      protein: 31,
      carbs: 0,
      fat: 4,
    });
    expect(res.summary.totalCalories).toBe(165);
  });

  it("rejects invalid or extreme quantities instead of computing bogus nutrition", async () => {
    const calcSpy = jest.spyOn(foodService, "calculateMacros");
    (foodRepository.searchFoods as jest.Mock).mockResolvedValue([mockRoti]);

    const badItems = [
      {
        candidateFoodName: "Roti",
        description: "Invalid negative",
        preparationMethod: "cooked",
        isMixedDish: false,
        visibleIngredients: [],
        estimatedPortion: {
          quantity: -2,
          unit: "piece",
          estimatedGrams: null,
          portionConfidence: "uncertain" as const,
        },
        recognitionConfidence: "medium" as const,
        uncertaintyIndicators: [],
      },
      {
        candidateFoodName: "Roti",
        description: "Extreme value",
        preparationMethod: "cooked",
        isMixedDish: false,
        visibleIngredients: [],
        estimatedPortion: {
          quantity: 50000,
          unit: "g",
          estimatedGrams: Infinity,
          portionConfidence: "uncertain" as const,
        },
        recognitionConfidence: "medium" as const,
        uncertaintyIndicators: [],
      },
    ];

    const res = await foodRecognitionMatchingService.buildMealAnalysisResponse(
      makeRecognition(badItems),
      baseMetadata
    );

    expect(calcSpy).not.toHaveBeenCalled();
    expect(res.proposals[0].portionStatus).toBe("unavailable");
    expect(res.proposals[0].candidates[0].preview).toBeNull();
    expect(res.proposals[1].portionStatus).toBe("unavailable");
    expect(res.proposals[1].candidates[0].preview).toBeNull();
    expect(res.summary.totalCalories).toBe(0);
    expect(res.summary.unresolvedCount).toBe(2);
    expect(res.summary.isPartial).toBe(true);
  });

  describe("Batch 1 Regression: Macro Parity (H4), Ambiguity (M1) & Summary Breakdown", () => {
    it("preserves decimal perBaseNutrition precision and achieves exact parity with FoodService at 250g and 1000g (H4)", async () => {
      (foodRepository.searchFoods as jest.Mock).mockResolvedValue([mockChickenGrilled]);

      const recognition = makeRecognition([
        {
          candidateFoodName: "grilled chicken breast",
          description: "250g grilled chicken breast",
          preparationMethod: "grilled",
          isMixedDish: false,
          visibleIngredients: ["chicken breast"],
          estimatedPortion: {
            quantity: 250,
            unit: "g",
            estimatedGrams: 250,
            portionConfidence: "high",
          },
          recognitionConfidence: "high",
          uncertaintyIndicators: [],
        },
      ]);

      const res = await foodRecognitionMatchingService.buildMealAnalysisResponse(
        recognition,
        baseMetadata
      );

      const candidate = res.proposals[0].candidates[0];
      expect(candidate.food.perBaseNutrition.fat).toBe(3.6);
      expect(candidate.food.category).toBe("Poultry");
      expect(candidate.food.aliases).toContain("grilled chicken breast");

      // 250g: 3.6 * 2.5 = 9g fat (NOT pre-rounded 4 * 2.5 = 10g)
      const expected250 = await foodService.calculateMacros("Chicken, breast, grilled", 250, "g");
      expect(candidate.preview).toEqual(expected250);
      expect(candidate.preview?.fat).toBe(9);
    });

    it("includes category/aliases and handles beverage liquids (ml, l, cup, glass) + decimals + fractional quantities (H4)", async () => {
      const beverageWithoutNameKeyword = {
        _id: "food-ensure",
        name: "ABBOTT ENSURE PLUS ready-to-drink",
        aliases: ["nutritional shake", "supplement drink"],
        category: "Beverages",
        baseQuantity: 100,
        baseUnit: "g",
        calories: 141.4,
        protein: 5.42,
        carbs: 20.1,
        fat: 4.55,
        servings: [],
      };
      (foodRepository.getFoodByName as jest.Mock).mockImplementation(async (name: string) => {
        if (name.toLowerCase() === beverageWithoutNameKeyword.name.toLowerCase()) {
          return beverageWithoutNameKeyword;
        }
        return [mockRoti, mockChickenGrilled, mockChickenFried, mockWhey].find(
          (f) => f.name.toLowerCase() === name.toLowerCase()
        ) || null;
      });
      (foodRepository.searchFoods as jest.Mock).mockResolvedValue([beverageWithoutNameKeyword]);

      const recognition = makeRecognition([
        {
          candidateFoodName: "nutritional shake",
          description: "0.25 liter bottle of shake",
          preparationMethod: "raw",
          isMixedDish: false,
          visibleIngredients: ["shake"],
          estimatedPortion: {
            quantity: 0.25,
            unit: "l",
            estimatedGrams: 250,
            portionConfidence: "high",
          },
          recognitionConfidence: "high",
          uncertaintyIndicators: [],
        },
      ]);

      const res = await foodRecognitionMatchingService.buildMealAnalysisResponse(
        recognition,
        baseMetadata
      );

      const candidate = res.proposals[0].candidates[0];
      expect(candidate.food.category).toBe("Beverages");
      expect(candidate.food.aliases).toContain("nutritional shake");
      expect(candidate.effectiveUnit).toBe("l");
      expect(candidate.food.perBaseNutrition).toEqual({
        calories: 141.4,
        protein: 5.42,
        carbs: 20.1,
        fat: 4.55,
      });

      const backendDirect = await foodService.calculateMacros(
        beverageWithoutNameKeyword.name,
        0.25,
        "l"
      );
      expect(candidate.preview).toEqual(backendDirect);
    });

    it("never auto-selects a single weak match or low-confidence recognition and excludes unresolved items from confirmed totals (M1)", async () => {
      const weakSubstringMatch = {
        _id: "food-weak",
        name: "Spicy chicken noodle casserole bake",
        aliases: [],
        category: "Mixed Dishes",
        baseQuantity: 100,
        baseUnit: "g",
        calories: 190,
        protein: 11,
        carbs: 18,
        fat: 8,
        servings: [],
      };
      (foodRepository.getFoodByName as jest.Mock).mockResolvedValueOnce(weakSubstringMatch);
      (foodRepository.searchFoods as jest.Mock).mockResolvedValueOnce([weakSubstringMatch]);

      const resWeak = await foodRecognitionMatchingService.buildMealAnalysisResponse(
        makeRecognition([
          {
            candidateFoodName: "noodle",
            description: "Bowl containing noodles",
            preparationMethod: "cooked",
            isMixedDish: false,
            visibleIngredients: ["noodles"],
            estimatedPortion: {
              quantity: 200,
              unit: "g",
              estimatedGrams: 200,
              portionConfidence: "medium",
            },
            recognitionConfidence: "medium",
            uncertaintyIndicators: [],
          },
        ]),
        baseMetadata
      );

      expect(resWeak.proposals[0].candidates).toHaveLength(1);
      expect(resWeak.proposals[0].candidates[0].matchScore).toBeLessThan(600);
      expect(resWeak.proposals[0].status).toBe("ambiguous");
      expect(resWeak.proposals[0].selectedCandidateId).toBeNull();
      expect(resWeak.proposals[0].requiresReview).toBe(true);
      expect(resWeak.summary.confirmedCount).toBe(0);
      expect(resWeak.summary.unresolvedCount).toBe(1);
      expect(resWeak.summary.confirmedTotals.calories).toBe(0);
      expect(resWeak.summary.totalCalories).toBe(0);

      // Low recognition confidence on an exact match must also set status='ambiguous' & selectedCandidateId=null
      (foodRepository.getFoodByName as jest.Mock).mockResolvedValueOnce(mockRoti);
      (foodRepository.searchFoods as jest.Mock).mockResolvedValueOnce([mockRoti]);
      const resLowConf = await foodRecognitionMatchingService.buildMealAnalysisResponse(
        makeRecognition([
          {
            candidateFoodName: "Roti",
            description: "Blurry flatbread",
            preparationMethod: "cooked",
            isMixedDish: false,
            visibleIngredients: ["flatbread"],
            estimatedPortion: {
              quantity: 2,
              unit: "piece",
              estimatedGrams: 80,
              portionConfidence: "low",
            },
            recognitionConfidence: "low",
            uncertaintyIndicators: ["Blurry edge"],
          },
        ]),
        baseMetadata
      );

      expect(resLowConf.proposals[0].status).toBe("ambiguous");
      expect(resLowConf.proposals[0].selectedCandidateId).toBeNull();
      expect(resLowConf.summary.totalCalories).toBe(0);
      expect(resLowConf.summary.unresolvedCount).toBe(1);
    });

    it("separates confirmed, estimated (mixed dish/uncertain), and unresolved nutrition in summary across mixed plates (M1)", async () => {
      const mockCurry = {
        _id: "food-curry",
        name: "Paneer Curry",
        aliases: [],
        category: "Entrees",
        baseQuantity: 100,
        baseUnit: "g",
        calories: 210,
        protein: 9,
        carbs: 8,
        fat: 16,
        servings: [],
      };
      (foodRepository.getFoodByName as jest.Mock).mockImplementation(async (name: string) => {
        return [mockRoti, mockCurry, mockChickenGrilled, mockChickenFried].find(
          (f) => f.name.toLowerCase() === name.toLowerCase()
        ) || null;
      });
      (foodRepository.searchFoods as jest.Mock).mockImplementation(async (q: string) => {
        if (q.includes("roti")) return [mockRoti];
        if (q.includes("curry")) return [mockCurry];
        if (q.includes("chicken")) return [mockChickenGrilled, mockChickenFried];
        return [];
      });

      const res = await foodRecognitionMatchingService.buildMealAnalysisResponse(
        makeRecognition([
          {
            // Confirmed exact match
            candidateFoodName: "Roti",
            description: "2 cooked rotis",
            preparationMethod: "cooked",
            isMixedDish: false,
            visibleIngredients: ["wheat"],
            estimatedPortion: { quantity: 2, unit: "piece", estimatedGrams: 80, portionConfidence: "high" },
            recognitionConfidence: "high",
            uncertaintyIndicators: [],
          },
          {
            // Mixed dish with uncertain portion -> estimatedTotals, NOT confirmedTotals
            candidateFoodName: "Paneer Curry",
            description: "Bowl of paneer curry",
            preparationMethod: "curried",
            isMixedDish: true,
            visibleIngredients: ["paneer", "gravy"],
            estimatedPortion: { quantity: 200, unit: "g", estimatedGrams: 200, portionConfidence: "low" },
            recognitionConfidence: "high",
            uncertaintyIndicators: ["Gravy depth uncertain"],
          },
          {
            // Ambiguous tie -> unresolved
            candidateFoodName: "chicken breast",
            description: "Cooked chicken breast",
            preparationMethod: "cooked",
            isMixedDish: false,
            visibleIngredients: ["chicken"],
            estimatedPortion: { quantity: 150, unit: "g", estimatedGrams: 150, portionConfidence: "medium" },
            recognitionConfidence: "high",
            uncertaintyIndicators: [],
          },
        ]),
        baseMetadata
      );

      expect(res.summary.confirmedCount).toBe(1);
      expect(res.summary.confirmedTotals.calories).toBe(208);
      expect(res.summary.estimatedCount).toBe(1);
      expect(res.summary.estimatedTotals.calories).toBe(420);
      expect(res.summary.unresolvedCount).toBe(1);
      expect(res.summary.isPartial).toBe(true);
      expect(res.summary.reviewRequiredCount).toBe(2);
    });
  });

  describe("Batch 2 Regression: Cancellation During Matching (M5)", () => {
    it("stops querying food database when abortSignal aborts mid-matching", async () => {
      const controller = new AbortController();
      (foodRepository.searchFoods as jest.Mock).mockImplementationOnce(async () => {
        // Client disconnects right after the first food search resolves
        controller.abort();
        return [mockRoti];
      });

      const twoItemRecognition = makeRecognition([
        {
          candidateFoodName: "Roti",
          description: "Roti",
          preparationMethod: "cooked",
          isMixedDish: false,
          visibleIngredients: ["wheat"],
          estimatedPortion: { quantity: 1, unit: "piece", estimatedGrams: 40, portionConfidence: "high" },
          recognitionConfidence: "high",
          uncertaintyIndicators: [],
        },
        {
          candidateFoodName: "grilled chicken breast",
          description: "Chicken",
          preparationMethod: "grilled",
          isMixedDish: false,
          visibleIngredients: ["chicken"],
          estimatedPortion: { quantity: 150, unit: "g", estimatedGrams: 150, portionConfidence: "high" },
          recognitionConfidence: "high",
          uncertaintyIndicators: [],
        },
      ]);

      await expect(
        foodRecognitionMatchingService.buildMealAnalysisResponse(
          twoItemRecognition,
          baseMetadata,
          controller.signal
        )
      ).rejects.toThrow("cancelled");

      // Should abort before querying the second item
      expect(foodRepository.searchFoods).toHaveBeenCalledTimes(1);
    });
  });
});
