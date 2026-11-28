import type {
  DeterministicMacroPreview,
  MealImageFoodCandidate,
  NutritionFood,
} from "../types";

const MEASUREMENT_UNITS = new Set([
  "g",
  "kg",
  "ml",
  "l",
  "oz",
  "lb",
  "cup",
  "cups",
  "tbsp",
  "tsp",
  "fl oz",
  "glass",
  "glasses",
  "scoop",
  "scoops",
]);

const SENTINEL_UNITS = new Set(["", "unknown", "unavailable", "none", "n/a"]);

export function isSentinelUnit(unit: string | null | undefined): boolean {
  return SENTINEL_UNITS.has((unit || "").trim().toLowerCase());
}

export function isMeasurementUnit(unit: string): boolean {
  return MEASUREMENT_UNITS.has((unit || "").trim().toLowerCase());
}

function classifyFoodProfile(food: Pick<MealImageFoodCandidate["food"], "name" | "aliases" | "category" | "baseUnit">) {
  const name = (food.name || "").toLowerCase();
  const aliases = (food.aliases || []).map((a) => (a || "").toLowerCase());
  const category = (food.category || "").toLowerCase();
  const normalizedBaseUnit = (food.baseUnit || "g").trim().toLowerCase();

  const isEgg =
    (/\b(egg|eggs)\b/i.test(name) &&
      !/\beggplant\b/i.test(name) &&
      !/\b(roll|rolls|custard|custards)\b/i.test(name)) ||
    aliases.some((a) => /\b(egg|eggs)\b/i.test(a) && !/\beggplant\b/i.test(a));

  const isBanana =
    (/\b(banana|bananas)\b/i.test(name) && !/\b(pepper|peppers)\b/i.test(name)) ||
    aliases.some((a) => /\b(banana|bananas)\b/i.test(a) && !/\b(pepper|peppers)\b/i.test(a));

  const isRoti =
    (/\b(roti|rotis|chapati|chapatis|phulka)\b/i.test(name) && !/\brotisserie\b/i.test(name)) ||
    aliases.some((a) => /\b(roti|rotis|chapati|chapatis|phulka)\b/i.test(a));

  const isProteinPowder =
    /\b(whey|protein powder)\b/i.test(name) ||
    aliases.some((a) => /\b(whey|protein powder)\b/i.test(a));

  const isFluidMilk =
    (/\b(milk|dudh)\b/i.test(name) || aliases.some((a) => /\b(milk|dudh)\b/i.test(a))) &&
    !/\b(biscuit|biscuits|waffle|waffles|pancake|pancakes|bar|bars|cookie|cookies|cake|cakes|chocolate)\b/i.test(
      name
    );

  // Aligns 1:1 with FoodService.calculateMacros liquid classification
  const isLiquid =
    normalizedBaseUnit === "ml" ||
    normalizedBaseUnit === "l" ||
    category.includes("beverage") ||
    ((name.includes("milk") || name.includes("dudh")) &&
      !name.includes("powder") &&
      !name.includes("biscuit") &&
      !name.includes("waffle") &&
      !name.includes("bar")) ||
    name.includes("juice") ||
    name.includes("water") ||
    name.includes("oil");

  return {
    name,
    aliases,
    category,
    normalizedBaseUnit,
    isEgg,
    isBanana,
    isRoti,
    isProteinPowder,
    isFluidMilk,
    isLiquid,
  };
}

function getStandardServingEquivalent(
  food: Pick<MealImageFoodCandidate["food"], "name" | "aliases" | "category" | "baseUnit">,
  unit: string
): number | undefined {
  const u = (unit || "").trim().toLowerCase();
  const profile = classifyFoodProfile(food);
  const countUnits = ["piece", "pieces", "pc", "pcs", "item", "items", "serving", "servings"];

  if (profile.isEgg && (countUnits.includes(u) || u === "egg" || u === "eggs")) {
    return 50;
  }

  if (profile.isBanana && (countUnits.includes(u) || u === "banana" || u === "bananas")) {
    return 118;
  }

  if (
    profile.isRoti &&
    (countUnits.includes(u) || u === "roti" || u === "rotis" || u === "chapati" || u === "chapatis")
  ) {
    return 40;
  }

  if (profile.isProteinPowder && (u === "scoop" || u === "scoops" || u === "serving" || u === "servings")) {
    return 30;
  }

  if ((profile.isFluidMilk || profile.category.includes("beverage")) && (u === "glass" || u === "glasses")) {
    return 250;
  }

  if ((profile.isFluidMilk || profile.category.includes("beverage")) && (u === "cup" || u === "cups")) {
    return 240;
  }

  return undefined;
}

/**
 * Returns ONLY the valid, FoodService-compatible units for the given candidate food.
 * Does NOT inject incompatible current/sentinel units.
 */
export function getSupportedUnitsForCandidate(
  food: MealImageFoodCandidate["food"]
): string[] {
  const units = new Set<string>();
  const profile = classifyFoodProfile(food);
  const baseUnit = profile.normalizedBaseUnit || "g";

  units.add(baseUnit);
  if (baseUnit === "g") units.add("kg");
  if (baseUnit === "kg") units.add("g");
  if (baseUnit === "ml") units.add("l");
  if (baseUnit === "l") units.add("ml");

  if (profile.isLiquid) {
    if (baseUnit === "g") {
      units.add("ml");
      units.add("l");
    } else if (baseUnit === "ml") {
      units.add("g");
    }
  }

  for (const s of food.servings || []) {
    if (s.unit && s.unit.trim() && !isSentinelUnit(s.unit)) {
      units.add(s.unit.trim().toLowerCase());
    }
  }

  if (baseUnit === "g" || baseUnit === "ml") {
    if (profile.isEgg || profile.isBanana || profile.isRoti) {
      units.add("piece");
    }
    if (profile.isProteinPowder) {
      units.add("scoop");
    }
    if (profile.isFluidMilk || profile.category.includes("beverage")) {
      units.add("glass");
      units.add("cup");
    }
  }

  return Array.from(units);
}

/**
 * Computes a deterministic client-side macro preview strictly from database food
 * entry nutrition values and serving conversions (never from AI estimates).
 * Preserves per-base precision until final multiplication, matching FoodService.calculateMacros.
 */
export function computeCandidateMacroPreview(
  food: MealImageFoodCandidate["food"],
  quantity: number,
  unit: string
): { preview: DeterministicMacroPreview | null; error: string | null } {
  if (!Number.isFinite(quantity) || quantity <= 0) {
    return { preview: null, error: "Enter a positive quantity." };
  }
  if (quantity > 10000) {
    return { preview: null, error: "Quantity cannot exceed 10,000." };
  }

  const normalizedUnit = (unit || "").trim().toLowerCase();
  if (!normalizedUnit || isSentinelUnit(normalizedUnit)) {
    return { preview: null, error: "Select a valid measurement unit." };
  }

  if (!isMeasurementUnit(normalizedUnit) && !Number.isInteger(quantity)) {
    return {
      preview: null,
      error: `Quantity for "${unit}" must be a whole number.`,
    };
  }

  const profile = classifyFoodProfile(food);
  const normalizedBaseUnit = profile.normalizedBaseUnit;
  const baseQty = food.baseQuantity > 0 ? food.baseQuantity : 100;
  let multiplier: number | null = null;

  let servingEquivalent: number | undefined;
  if (food.servings && food.servings.length > 0) {
    const isPlural = normalizedUnit.endsWith("s");
    const singular = isPlural ? normalizedUnit.slice(0, -1) : normalizedUnit;
    const plural = isPlural ? normalizedUnit : `${normalizedUnit}s`;

    const serving = food.servings.find((s) => {
      const sUnit = (s.unit || "").trim().toLowerCase();
      return (
        sUnit === normalizedUnit ||
        sUnit === singular ||
        sUnit === plural ||
        (["rotis", "roti", "chapati", "chapatis"].includes(normalizedUnit) && sUnit === "piece") ||
        (["eggs", "egg"].includes(normalizedUnit) && sUnit === "piece") ||
        (["bananas", "banana"].includes(normalizedUnit) && sUnit === "piece")
      );
    });

    if (serving) {
      servingEquivalent = serving.equivalent / (serving.quantity || 1);
    }
  }

  if (servingEquivalent === undefined) {
    servingEquivalent = getStandardServingEquivalent(food, normalizedUnit);
  }

  if (servingEquivalent !== undefined && (normalizedBaseUnit === "g" || normalizedBaseUnit === "ml")) {
    multiplier = (quantity * servingEquivalent) / baseQty;
  } else if (normalizedUnit === normalizedBaseUnit) {
    multiplier = quantity / baseQty;
  } else if (normalizedUnit === "kg" && normalizedBaseUnit === "g") {
    multiplier = (quantity * 1000) / baseQty;
  } else if (normalizedUnit === "g" && normalizedBaseUnit === "kg") {
    multiplier = quantity / 1000 / baseQty;
  } else if (normalizedUnit === "l" && normalizedBaseUnit === "ml") {
    multiplier = (quantity * 1000) / baseQty;
  } else if (normalizedUnit === "ml" && normalizedBaseUnit === "l") {
    multiplier = quantity / 1000 / baseQty;
  } else if (profile.isLiquid && normalizedUnit === "ml" && normalizedBaseUnit === "g") {
    multiplier = quantity / baseQty;
  } else if (profile.isLiquid && normalizedUnit === "g" && normalizedBaseUnit === "ml") {
    multiplier = quantity / baseQty;
  } else if (profile.isLiquid && normalizedUnit === "l" && normalizedBaseUnit === "g") {
    multiplier = (quantity * 1000) / baseQty;
  } else if (
    (normalizedUnit === "pieces" && normalizedBaseUnit === "piece") ||
    (normalizedUnit === "piece" && normalizedBaseUnit === "pieces") ||
    (normalizedUnit === "servings" && normalizedBaseUnit === "serving") ||
    (normalizedUnit === "serving" && normalizedBaseUnit === "servings")
  ) {
    multiplier = quantity / baseQty;
  }

  if (multiplier === null || multiplier <= 0) {
    return {
      preview: null,
      error: `Unit "${unit}" is not compatible with "${food.name}" (${food.baseUnit}).`,
    };
  }

  const perBase = food.perBaseNutrition;
  return {
    preview: {
      calories: Math.max(0, Math.round(perBase.calories * multiplier)),
      protein: Math.max(0, Math.round(perBase.protein * multiplier)),
      carbs: Math.max(0, Math.round(perBase.carbs * multiplier)),
      fat: Math.max(0, Math.round(perBase.fat * multiplier)),
    },
    error: null,
  };
}

export function foodToCandidate(
  food: NutritionFood,
  quantity: number,
  unit: string
): MealImageFoodCandidate {
  const foodDto: MealImageFoodCandidate["food"] = {
    _id: food._id || food.name,
    name: food.name,
    aliases: Array.isArray(food.aliases) ? food.aliases : [],
    category: food.category || "",
    baseQuantity: food.baseQuantity,
    baseUnit: food.baseUnit,
    servings: food.servings || [],
    perBaseNutrition: {
      calories: Number.isFinite(food.calories) ? Math.max(0, food.calories) : 0,
      protein: Number.isFinite(food.protein) ? Math.max(0, food.protein) : 0,
      carbs: Number.isFinite(food.carbs) ? Math.max(0, food.carbs) : 0,
      fat: Number.isFinite(food.fat) ? Math.max(0, food.fat) : 0,
    },
  };

  const supportedUnits = getSupportedUnitsForCandidate(foodDto);
  const normalizedUnit = (unit || "").trim().toLowerCase();
  const resolvedUnit = supportedUnits.includes(normalizedUnit)
    ? normalizedUnit
    : foodDto.servings[0]?.unit?.trim().toLowerCase() || foodDto.baseUnit;
  const resolvedQty =
    Number.isFinite(quantity) && quantity > 0 ? quantity : food.baseQuantity;

  const { preview } = computeCandidateMacroPreview(foodDto, resolvedQty, resolvedUnit);
  return {
    food: foodDto,
    matchScore: 1000,
    matchConfidence: "high",
    effectiveQuantity: Number.isFinite(quantity) && quantity > 0 ? resolvedQty : null,
    effectiveUnit: resolvedUnit,
    preview,
  };
}
