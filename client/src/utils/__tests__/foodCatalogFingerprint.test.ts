import {
  buildFoodCatalogFingerprint,
  candidateFoodToCatalogSnapshot,
  nutritionFoodToCatalogSnapshot,
} from "../foodCatalogFingerprint";

describe("foodCatalogFingerprint", () => {
  it("produces deterministic canonical strings independent of serving order and casing", () => {
    const fpA = buildFoodCatalogFingerprint({
      baseQuantity: 100,
      baseUnit: "G ",
      calories: 155,
      protein: 13.004,
      carbs: 1.1,
      fat: 11,
      servings: [
        { unit: "Piece", quantity: 1, equivalent: 50 },
        { unit: "egg", quantity: 1, equivalent: 50 },
      ],
    });

    const fpB = buildFoodCatalogFingerprint({
      baseQuantity: 100,
      baseUnit: "g",
      calories: 155,
      protein: 13,
      carbs: 1.1,
      fat: 11,
      servings: [
        { unit: "EGG", quantity: 1, equivalent: 50 },
        { unit: "piece", quantity: 1, equivalent: 50 },
      ],
    });

    expect(fpA).toBe("v1|100|g|155|13|1.1|11|egg:1:50,piece:1:50");
    expect(fpB).toBe(fpA);
  });

  it("produces matching fingerprints for NutritionFood and MealImageFoodCandidate shapes", () => {
    const fromSearch = nutritionFoodToCatalogSnapshot({
      _id: "f1",
      name: "Chicken Breast",
      baseQuantity: 100,
      baseUnit: "g",
      calories: 165,
      protein: 31,
      carbs: 0,
      fat: 3.6,
      servings: [],
    });

    const fromCandidate = candidateFoodToCatalogSnapshot({
      _id: "f1",
      name: "Chicken Breast",
      baseQuantity: 100,
      baseUnit: "g",
      perBaseNutrition: { calories: 165, protein: 31, carbs: 0, fat: 3.6 },
      servings: [],
    });

    expect(fromSearch.fingerprint).toBe(fromCandidate.fingerprint);
    expect(fromSearch.fingerprint).toBe("v1|100|g|165|31|0|3.6|");
  });
});
