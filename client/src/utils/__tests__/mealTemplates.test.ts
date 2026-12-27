import {
  computeMealItemsPreview,
  scaleMealItemQuantity,
  buildEditorInitialFromEntry,
  resolveSubmissionClientRequestId,
} from "../mealTemplates";
import type { EditableMealItem } from "../../types/mealTemplate.types";

const chickenFood = {
  _id: "food-chicken",
  name: "Chicken Breast, raw",
  aliases: ["chicken breast"],
  category: "meat",
  baseQuantity: 100,
  baseUnit: "g",
  servings: [],
  perBaseNutrition: { calories: 165, protein: 31, carbs: 0, fat: 3.6 },
};

const eggFood = {
  _id: "food-egg",
  name: "Egg, whole, boiled",
  aliases: ["egg"],
  category: "egg",
  baseQuantity: 100,
  baseUnit: "g",
  servings: [{ unit: "piece", quantity: 1, equivalent: 50 }],
  perBaseNutrition: { calories: 155, protein: 13, carbs: 1.1, fat: 11 },
};

describe("mealTemplates utilities — deterministic scaling & preview", () => {
  it("scales measurement units accurately and warns instead of creating fractional count units", () => {
    expect(scaleMealItemQuantity(200, "g", 0.5)).toEqual({ quantity: 100, warning: null });
    expect(scaleMealItemQuantity(150, "g", 1.5)).toEqual({ quantity: 225, warning: null });
    expect(scaleMealItemQuantity(2, "piece", 1.5)).toEqual({ quantity: 3, warning: null });
    expect(scaleMealItemQuantity(1, "piece", 0.5).quantity).toBeNull();
    expect(scaleMealItemQuantity(1, "piece", 0.5).warning).toContain("whole number");
  });

  it("computes deterministic totals strictly from catalog metadata and keeps totals null when any item is unavailable", () => {
    const validItems: EditableMealItem[] = [
      {
        localId: "a",
        foodId: "food-chicken",
        foodName: chickenFood.name,
        quantity: 200,
        unit: "g",
        baseQuantityRef: 200,
        availability: "available",
        unavailableReason: null,
        food: chickenFood,
      },
      {
        localId: "b",
        foodId: "food-egg",
        foodName: eggFood.name,
        quantity: 2,
        unit: "piece",
        baseQuantityRef: 2,
        availability: "available",
        unavailableReason: null,
        food: eggFood,
      },
    ];

    const okPreview = computeMealItemsPreview(validItems);
    expect(okPreview.canSubmit).toBe(true);
    expect(okPreview.totals).toEqual({
      calories: 330 + 155,
      protein: 62 + 13,
      carbs: 0 + 1,
      fat: 7 + 11,
    });

    const withUnavailable: EditableMealItem[] = [
      ...validItems,
      {
        localId: "c",
        foodId: "deleted-food",
        foodName: "Old Bar",
        quantity: 1,
        unit: "piece",
        baseQuantityRef: 1,
        availability: "unavailable_food",
        unavailableReason: "Food is no longer available in the catalog.",
        food: null,
      },
    ];

    const blockedPreview = computeMealItemsPreview(withUnavailable);
    expect(blockedPreview.canSubmit).toBe(false);
    expect(blockedPreview.unavailableCount).toBe(1);
    expect(blockedPreview.totals).toBeNull();
    expect(blockedPreview.knownTotals.calories).toBe(485);
  });

  it("builds template editor initial state from an existing nutrition entry", () => {
    const init = buildEditorInitialFromEntry({
      _id: "entry-1",
      user: "u-1",
      date: "2026-12-25",
      foodName: "Chicken Breast, raw",
      quantity: 200,
      unit: "g",
      calories: 330,
      protein: 62,
      carbs: 0,
      fat: 7,
      createdAt: "2026-12-25T10:00:00.000Z",
      updatedAt: "2026-12-25T10:00:00.000Z",
    });

    expect(init.mode).toBe("create");
    expect(init.name).toBe("Chicken Breast, raw");
    expect(init.items).toHaveLength(1);
    expect(init.items[0].quantity).toBe(200);
    expect(init.items[0].unit).toBe("g");
  });

  it("reuses clientRequestId on identical retry and rotates when payload changes after prior submit", () => {
    const initial = resolveSubmissionClientRequestId({
      currentId: "req-initial-001",
      previousSignature: null,
      nextSignature: '{"qty":100}',
    });
    expect(initial).toEqual({
      clientRequestId: "req-initial-001",
      nextSignature: '{"qty":100}',
      rotated: false,
    });

    const retrySame = resolveSubmissionClientRequestId({
      currentId: initial.clientRequestId,
      previousSignature: initial.nextSignature,
      nextSignature: '{"qty":100}',
    });
    expect(retrySame).toEqual({
      clientRequestId: "req-initial-001",
      nextSignature: '{"qty":100}',
      rotated: false,
    });

    const edited = resolveSubmissionClientRequestId({
      currentId: initial.clientRequestId,
      previousSignature: initial.nextSignature,
      nextSignature: '{"qty":200}',
    });
    expect(edited.rotated).toBe(true);
    expect(edited.clientRequestId).not.toBe("req-initial-001");
    expect(edited.nextSignature).toBe('{"qty":200}');
  });
});
