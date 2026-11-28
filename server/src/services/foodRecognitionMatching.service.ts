import { IFood } from "../models/Food";
import { foodService } from "./food.service";
import { VisionAnalysisMetadata } from "./vision/vision.types";
import { VisionCancelledError } from "./vision/vision.errors";
import {
  DeterministicNutritionPreviewDTO,
  FoodRecognitionItem,
  FoodRecognitionOutput,
  MatchedFoodCandidateDTO,
  MealImageAnalysisOverallStatus,
  MealImageAnalysisResponseDTO,
  MealImageProposalDTO,
  PortionEstimationStatus,
} from "../types/foodRecognition.types";

export const MEAL_IMAGE_DISCLAIMER =
  "Image-derived food identifications and portion estimates are approximate. Nutrition values are calculated deterministically from the food database—please review and adjust items and quantities before logging.";

const MIN_PLAUSIBLE_SCORE = 300;
const MAX_CANDIDATES_PER_ITEM = 5;
const MAX_SAFE_QUANTITY = 10000;

const PREP_MODIFIERS = new Set([
  "grilled",
  "boiled",
  "hard-boiled",
  "soft-boiled",
  "scrambled",
  "poached",
  "fried",
  "pan-fried",
  "deep-fried",
  "stir-fried",
  "steamed",
  "roasted",
  "baked",
  "raw",
  "cooked",
  "sliced",
  "diced",
  "chopped",
  "shredded",
  "fresh",
  "curried",
  "sauteed",
  "mashed",
  "toasted",
  "smoked",
  "air-fried",
  "plain",
  "homemade",
]);

const STOP_WORDS = new Set(["with", "and", "in", "on", "of", "style", "a", "an", "the"]);

const COUNT_INCOMPATIBLE_WITH_DECIMAL = new Set([
  "piece",
  "pieces",
  "pc",
  "pcs",
  "item",
  "items",
  "slice",
  "slices",
  "roti",
  "rotis",
  "chapati",
  "chapatis",
  "egg",
  "eggs",
  "banana",
  "bananas",
  "serving",
  "servings",
]);

const PENALIZED_PROCESSED_TOKENS = ["dried", "powder", "dehydrated", "concentrate", "babyfood", "infant"];

const UNIT_ALIASES: Record<string, string> = {
  gram: "g",
  grams: "g",
  kilogram: "kg",
  kilograms: "kg",
  milliliter: "ml",
  milliliters: "ml",
  millilitre: "ml",
  millilitres: "ml",
  liter: "l",
  liters: "l",
  litre: "l",
  litres: "l",
  tablespoon: "tbsp",
  tablespoons: "tbsp",
  teaspoon: "tsp",
  teaspoons: "tsp",
};

function normalizeUnitAlias(rawUnit: string): string {
  const lowered = (rawUnit || "").trim().toLowerCase();
  return UNIT_ALIASES[lowered] ?? lowered;
}

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function singularize(word: string): string {
  if (word.endsWith("s") && !word.endsWith("ss") && !word.endsWith("us") && word.length > 2) {
    return word.slice(0, -1);
  }
  return word;
}

function normalizeFoodPhrase(input: string): string {
  return input
    .toLowerCase()
    .replace(/[()[\]]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function stripPreparationModifiers(phrase: string): string {
  const tokens = phrase.split(/\s+/).filter(Boolean);
  const remaining = tokens.filter((tok) => !PREP_MODIFIERS.has(tok));
  return remaining.length > 0 ? remaining.join(" ") : phrase;
}

function buildSearchQueries(item: FoodRecognitionItem): {
  primaryQuery: string;
  coreQuery: string;
  queries: string[];
} {
  const primaryQuery = normalizeFoodPhrase(item.candidateFoodName);
  const singularPrimary = singularize(primaryQuery);
  const coreQuery = stripPreparationModifiers(primaryQuery);
  const singularCore = singularize(coreQuery);

  const unique = new Set<string>();
  for (const candidate of [primaryQuery, singularPrimary, coreQuery, singularCore]) {
    if (candidate && candidate.length >= 2) {
      unique.add(candidate);
    }
  }

  return {
    primaryQuery,
    coreQuery,
    queries: Array.from(unique),
  };
}

function isValidPortionNumber(val: unknown): val is number {
  return (
    typeof val === "number" &&
    Number.isFinite(val) &&
    val > 0 &&
    val <= MAX_SAFE_QUANTITY
  );
}

function scoreFoodMatch(
  food: IFood,
  primaryQuery: string,
  coreQuery: string,
  preparationMethod: string,
  description: string
): number {
  const name = normalizeFoodPhrase(food.name || "");
  const aliases = Array.isArray(food.aliases)
    ? food.aliases.map((a) => normalizeFoodPhrase(a))
    : [];
  const prepLower = normalizeFoodPhrase(preparationMethod);
  const descLower = normalizeFoodPhrase(description);

  const primarySingular = singularize(primaryQuery);
  const coreSingular = singularize(coreQuery);

  let score = 0;

  // 1. Exact matches
  if (name === primaryQuery || name === primarySingular) {
    score = 1000;
  } else if (aliases.some((a) => a === primaryQuery || a === primarySingular)) {
    score = 950;
  } else if (
    coreQuery !== primaryQuery &&
    (name === coreQuery || name === coreSingular)
  ) {
    score = 890;
  } else if (
    coreQuery !== primaryQuery &&
    aliases.some((a) => a === coreQuery || a === coreSingular)
  ) {
    score = 860;
  } else if (
    name.startsWith(`${primaryQuery},`) ||
    name.startsWith(`${primarySingular},`) ||
    name.startsWith(`${coreQuery},`) ||
    name.startsWith(`${coreSingular},`)
  ) {
    score = 820;
  } else if (
    name.startsWith(`${primaryQuery} `) ||
    name.startsWith(`${primarySingular} `) ||
    name.startsWith(`${coreQuery} `) ||
    name.startsWith(`${coreSingular} `)
  ) {
    score = 780;
  } else {
    // 2. Token-based overlap against coreQuery
    const queryTokens = coreQuery
      .split(/[\s,/-]+/)
      .map(singularize)
      .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));

    if (queryTokens.length > 0) {
      let matchedTokens = 0;
      for (const tok of queryTokens) {
        const tokRegex = new RegExp(`\\b${escapeRegex(tok)}`, "i");
        if (tokRegex.test(name) || aliases.some((a) => tokRegex.test(a))) {
          matchedTokens++;
        }
      }

      if (matchedTokens === queryTokens.length) {
        const nameTokenCount = Math.max(
          1,
          name.split(/[\s,/-]+/).filter(Boolean).length
        );
        const specificityBonus = Math.round(
          (queryTokens.length / nameTokenCount) * 60
        );
        // A single generic token inside a long compound dish (e.g. "noodle" in a 5-word casserole)
        // is a weak/ambiguous match rather than a confident auto-selection.
        score =
          queryTokens.length === 1 && nameTokenCount >= 4
            ? 480 + specificityBonus
            : 650 + specificityBonus;
      } else if (queryTokens.length >= 2 && matchedTokens >= Math.ceil(queryTokens.length / 2)) {
        score = Math.round((matchedTokens / queryTokens.length) * 520);
      }
    }

    // 3. Whole-word / substring fallback if token check gave 0
    if (score === 0 && coreSingular.length >= 3) {
      const wordRegex = new RegExp(`\\b${escapeRegex(coreSingular)}\\b`, "i");
      if (aliases.some((a) => wordRegex.test(a))) {
        score = 550;
      } else if (wordRegex.test(name)) {
        score = 500;
      } else if (aliases.some((a) => a.includes(coreSingular))) {
        score = 350;
      } else if (name.includes(coreSingular)) {
        score = 300;
      }
    }
  }

  if (score === 0) {
    return 0;
  }

  // 4. Preparation method alignment
  if (prepLower && prepLower !== "unknown" && prepLower !== "unavailable") {
    const prepTokens = prepLower
      .split(/[\s,/-]+/)
      .filter((t) => t.length >= 3 && !STOP_WORDS.has(t));
    for (const pt of prepTokens) {
      if (name.includes(pt) || aliases.some((a) => a.includes(pt))) {
        score += 55;
      } else if (
        (pt === "cooked" || pt === "grilled" || pt === "boiled" || pt === "roasted") &&
        name.includes("raw")
      ) {
        score -= 25;
      }
    }
  }

  // 5. Penalize dried/powdered/infant forms unless explicitly described
  for (const token of PENALIZED_PROCESSED_TOKENS) {
    const requested =
      primaryQuery.includes(token) || descLower.includes(token);
    if (!requested && name.includes(token)) {
      score -= 120;
    }
  }

  return Math.max(0, score);
}

function classifyMatchConfidence(score: number): "high" | "medium" | "low" {
  if (score >= 850) return "high";
  if (score >= 600) return "medium";
  return "low";
}

function derivePerBaseNutrition(food: IFood): DeterministicNutritionPreviewDTO {
  return {
    calories:
      typeof food.calories === "number" && Number.isFinite(food.calories)
        ? Math.max(0, food.calories)
        : 0,
    protein:
      typeof food.protein === "number" && Number.isFinite(food.protein)
        ? Math.max(0, food.protein)
        : 0,
    carbs:
      typeof food.carbs === "number" && Number.isFinite(food.carbs)
        ? Math.max(0, food.carbs)
        : 0,
    fat:
      typeof food.fat === "number" && Number.isFinite(food.fat)
        ? Math.max(0, food.fat)
        : 0,
  };
}

export class FoodRecognitionMatchingService {
  /**
   * Resolves effective quantity/unit and deterministically computes macros exclusively
   * via `foodService.calculateMacros`. Never uses any model-generated macro values.
   */
  private async calculateCandidatePreview(
    food: IFood,
    rawQuantity: number | null,
    rawUnit: string,
    rawGrams: number | null
  ): Promise<{
    effectiveQuantity: number | null;
    effectiveUnit: string | null;
    preview: DeterministicNutritionPreviewDTO | null;
  }> {
    const validQuantity = isValidPortionNumber(rawQuantity) ? rawQuantity : null;
    const validGrams = isValidPortionNumber(rawGrams) ? rawGrams : null;
    const normalizedUnit = normalizeUnitAlias(rawUnit);
    const hasUsableUnit =
      normalizedUnit.length > 0 &&
      normalizedUnit !== "unknown" &&
      normalizedUnit !== "unavailable";

    // Try primary quantity + unit if compatible with FoodService
    if (validQuantity !== null && hasUsableUnit) {
      const isDecimalCount =
        COUNT_INCOMPATIBLE_WITH_DECIMAL.has(normalizedUnit) &&
        !Number.isInteger(validQuantity);

      if (!isDecimalCount) {
        try {
          const preview = await foodService.calculateMacros(
            food.name,
            validQuantity,
            normalizedUnit
          );
          return {
            effectiveQuantity: validQuantity,
            effectiveUnit: normalizedUnit,
            preview,
          };
        } catch {
          // Unit is incompatible with this specific Food record; try gram fallback below
        }
      }
    }

    // Fall back to estimatedGrams ("g") via FoodService if reasonably inferred
    if (validGrams !== null) {
      try {
        const preview = await foodService.calculateMacros(
          food.name,
          validGrams,
          "g"
        );
        return {
          effectiveQuantity: validGrams,
          effectiveUnit: "g",
          preview,
        };
      } catch {
        // Food baseUnit may be count/liquid-incompatible with "g"
      }
    }

    return {
      effectiveQuantity: validQuantity ?? validGrams,
      effectiveUnit:
        validQuantity !== null && hasUsableUnit
          ? normalizedUnit
          : validGrams !== null
          ? "g"
          : null,
      preview: null,
    };
  }

  /**
   * Matches a single recognized food item against the Food database and computes
   * deterministic macro previews for plausible matches.
   */
  async matchRecognizedItem(
    item: FoodRecognitionItem,
    index: number,
    abortSignal?: AbortSignal
  ): Promise<MealImageProposalDTO> {
    if (abortSignal?.aborted) {
      throw new VisionCancelledError("Meal image analysis request was cancelled.");
    }

    const { primaryQuery, coreQuery, queries } = buildSearchQueries(item);
    const dedupedFoods = new Map<string, IFood>();

    for (const q of queries) {
      if (abortSignal?.aborted) {
        throw new VisionCancelledError("Meal image analysis request was cancelled.");
      }
      const results = await foodService.searchFoods(q);
      if (!Array.isArray(results)) continue;
      for (const food of results) {
        const idKey = food._id ? food._id.toString() : food.name;
        if (!dedupedFoods.has(idKey)) {
          dedupedFoods.set(idKey, food);
        }
      }
      if (dedupedFoods.size >= 15) {
        break;
      }
    }

    const scoredFoods = Array.from(dedupedFoods.values())
      .map((food) => ({
        food,
        score: scoreFoodMatch(
          food,
          primaryQuery,
          coreQuery,
          item.preparationMethod,
          item.description
        ),
      }))
      .filter((entry) => entry.score >= MIN_PLAUSIBLE_SCORE)
      .sort(
        (a, b) =>
          b.score - a.score ||
          (a.food.name || "").length - (b.food.name || "").length ||
          (a.food.name || "").localeCompare(b.food.name || "")
      );

    const topScore = scoredFoods[0]?.score ?? 0;
    const plausibleFoods = scoredFoods
      .filter(
        (entry) => entry.score >= Math.max(MIN_PLAUSIBLE_SCORE, topScore * 0.45)
      )
      .slice(0, MAX_CANDIDATES_PER_ITEM);

    const validQuantity = isValidPortionNumber(item.estimatedPortion.quantity)
      ? item.estimatedPortion.quantity
      : null;
    const validGrams = isValidPortionNumber(item.estimatedPortion.estimatedGrams)
      ? item.estimatedPortion.estimatedGrams
      : null;

    const candidates: MatchedFoodCandidateDTO[] = [];
    for (const entry of plausibleFoods) {
      if (abortSignal?.aborted) {
        throw new VisionCancelledError("Meal image analysis request was cancelled.");
      }
      const { food, score } = entry;
      const calc = await this.calculateCandidatePreview(
        food,
        validQuantity,
        item.estimatedPortion.unit,
        validGrams
      );

      const id = food._id ? food._id.toString() : food.name;
      candidates.push({
        food: {
          _id: id,
          name: food.name,
          aliases: Array.isArray(food.aliases) ? food.aliases : [],
          category: food.category || "",
          baseQuantity: food.baseQuantity,
          baseUnit: food.baseUnit,
          servings: Array.isArray(food.servings)
            ? food.servings.map((s) => ({
                unit: s.unit,
                quantity: s.quantity,
                equivalent: s.equivalent,
              }))
            : [],
          perBaseNutrition: derivePerBaseNutrition(food),
        },
        matchScore: score,
        matchConfidence: classifyMatchConfidence(score),
        effectiveQuantity: calc.effectiveQuantity,
        effectiveUnit: calc.effectiveUnit,
        preview: calc.preview,
      });
    }

    const hasCalculatedPreview = candidates.some((c) => c.preview !== null);
    let portionStatus: PortionEstimationStatus = "estimated";
    if (validQuantity === null && validGrams === null) {
      portionStatus = "unavailable";
    } else if (
      item.estimatedPortion.portionConfidence === "uncertain" ||
      item.estimatedPortion.portionConfidence === "unavailable" ||
      item.estimatedPortion.portionConfidence === "low" ||
      !hasCalculatedPreview
    ) {
      portionStatus = "uncertain";
    }

    const isLowRecognitionConfidence =
      item.recognitionConfidence === "low" ||
      item.recognitionConfidence === "uncertain" ||
      item.recognitionConfidence === "unavailable";

    let status: "matched" | "ambiguous" | "not_found" = "not_found";
    let selectedCandidateId: string | null = null;
    let requiresReview = true;

    if (candidates.length === 0) {
      status = "not_found";
      selectedCandidateId = null;
      requiresReview = true;
    } else if (candidates.length === 1) {
      const only = candidates[0];
      const clearSingle =
        only.matchScore >= 600 && !isLowRecognitionConfidence;
      if (clearSingle) {
        status = "matched";
        selectedCandidateId = only.food._id;
        requiresReview =
          item.isMixedDish ||
          portionStatus !== "estimated" ||
          item.recognitionConfidence !== "high";
      } else {
        // Weak single match or low recognition confidence: never silently auto-select.
        status = "ambiguous";
        selectedCandidateId = null;
        requiresReview = true;
      }
    } else {
      const [first, second] = candidates;
      const clearExactWinner =
        first.matchScore >= 950 &&
        first.matchScore - second.matchScore >= 100 &&
        !item.isMixedDish &&
        !isLowRecognitionConfidence;

      if (clearExactWinner) {
        status = "matched";
        selectedCandidateId = first.food._id;
        requiresReview =
          portionStatus !== "estimated" ||
          item.recognitionConfidence !== "high";
      } else {
        // Multiple plausible database entries: preserve user choice rather than guessing.
        status = "ambiguous";
        selectedCandidateId = null;
        requiresReview = true;
      }
    }

    const normalizedUnit = normalizeUnitAlias(item.estimatedPortion.unit);
    const hasUsableUnit =
      normalizedUnit.length > 0 &&
      normalizedUnit !== "unknown" &&
      normalizedUnit !== "unavailable";
    const displayQuantity =
      validQuantity ?? (validGrams !== null ? validGrams : null);
    const displayUnit =
      validQuantity !== null && hasUsableUnit
        ? normalizedUnit
        : validGrams !== null
        ? "g"
        : hasUsableUnit
        ? normalizedUnit
        : candidates[0]?.food.baseUnit || "serving";

    return {
      id: `meal-item-${index}`,
      extractedFood: item.candidateFoodName,
      description: item.description,
      preparationMethod: item.preparationMethod,
      isMixedDish: item.isMixedDish,
      visibleIngredients: item.visibleIngredients,
      quantity: displayQuantity,
      unit: displayUnit,
      estimatedGrams: validGrams,
      portionConfidence: item.estimatedPortion.portionConfidence,
      recognitionConfidence: item.recognitionConfidence,
      uncertaintyIndicators: item.uncertaintyIndicators,
      portionStatus,
      candidates,
      selectedCandidateId,
      requiresReview,
      status,
    };
  }

  /**
   * Maps a validated Gemini FoodRecognitionOutput into database-backed proposals
   * and deterministic nutrition summaries.
   */
  async buildMealAnalysisResponse(
    recognition: FoodRecognitionOutput,
    metadata: VisionAnalysisMetadata,
    abortSignal?: AbortSignal
  ): Promise<MealImageAnalysisResponseDTO> {
    const proposals: MealImageProposalDTO[] = [];

    for (let i = 0; i < recognition.items.length; i++) {
      if (abortSignal?.aborted) {
        throw new VisionCancelledError("Meal image analysis request was cancelled.");
      }
      const proposal = await this.matchRecognizedItem(
        recognition.items[i],
        i,
        abortSignal
      );
      proposals.push(proposal);
    }

    const confirmedTotals: DeterministicNutritionPreviewDTO = {
      calories: 0,
      protein: 0,
      carbs: 0,
      fat: 0,
    };
    const estimatedTotals: DeterministicNutritionPreviewDTO = {
      calories: 0,
      protein: 0,
      carbs: 0,
      fat: 0,
    };
    let confirmedCount = 0;
    let estimatedCount = 0;
    let unresolvedCount = 0;
    let reviewRequiredCount = 0;

    for (const proposal of proposals) {
      if (proposal.requiresReview) {
        reviewRequiredCount++;
      }
      const selected = proposal.selectedCandidateId
        ? proposal.candidates.find(
            (c) => c.food._id === proposal.selectedCandidateId
          )
        : undefined;

      // Invariant: ambiguous / not_found guesses must have selectedCandidateId = null
      // and never enter confirmedTotals or estimatedTotals.
      if (
        proposal.status === "matched" &&
        proposal.selectedCandidateId &&
        selected?.preview
      ) {
        if (proposal.requiresReview) {
          estimatedCount++;
          estimatedTotals.calories += selected.preview.calories;
          estimatedTotals.protein += selected.preview.protein;
          estimatedTotals.carbs += selected.preview.carbs;
          estimatedTotals.fat += selected.preview.fat;
        } else {
          confirmedCount++;
          confirmedTotals.calories += selected.preview.calories;
          confirmedTotals.protein += selected.preview.protein;
          confirmedTotals.carbs += selected.preview.carbs;
          confirmedTotals.fat += selected.preview.fat;
        }
      } else {
        unresolvedCount++;
      }
    }

    const matchedCount = confirmedCount + estimatedCount;
    const totalCalories = confirmedTotals.calories + estimatedTotals.calories;
    const totalProtein = confirmedTotals.protein + estimatedTotals.protein;
    const totalCarbs = confirmedTotals.carbs + estimatedTotals.carbs;
    const totalFat = confirmedTotals.fat + estimatedTotals.fat;
    const isPartial = proposals.length > 0 && unresolvedCount > 0;

    let status: MealImageAnalysisOverallStatus = "matched";
    if (
      recognition.imageAssessment.status === "no_food" ||
      (!recognition.imageAssessment.isFoodImage && proposals.length === 0)
    ) {
      status = "no_food";
    } else if (
      recognition.imageAssessment.status === "unsuitable" &&
      proposals.length === 0
    ) {
      status = "unsuitable";
    } else if (proposals.length === 0) {
      status = recognition.imageAssessment.isAmbiguous ? "ambiguous" : "no_food";
    } else if (
      recognition.imageAssessment.status === "ambiguous" ||
      recognition.imageAssessment.isAmbiguous ||
      proposals.some((p) => p.status === "ambiguous")
    ) {
      status = "ambiguous";
    } else if (reviewRequiredCount > 0 || proposals.some((p) => p.status === "not_found")) {
      status = "needs_review";
    }

    return {
      status,
      imageAssessment: recognition.imageAssessment,
      proposals,
      summary: {
        totalCalories,
        totalProtein,
        totalCarbs,
        totalFat,
        confirmedTotals,
        estimatedTotals,
        itemCount: proposals.length,
        matchedCount,
        confirmedCount,
        estimatedCount,
        unresolvedCount,
        reviewRequiredCount,
        isPartial,
      },
      disclaimer: MEAL_IMAGE_DISCLAIMER,
      metadata: {
        taskId: metadata.taskId,
        taskVersion: metadata.taskVersion,
        modelName: metadata.modelName,
        cached: metadata.cached,
        latencyMs: metadata.latencyMs,
      },
    };
  }
}

export const foodRecognitionMatchingService = new FoodRecognitionMatchingService();
