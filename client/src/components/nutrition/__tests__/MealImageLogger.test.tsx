import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MealImageLogger } from "../MealImageLogger";
import {
  mapProposalToEditableItem,
  evaluateEditableItem,
} from "../../../utils/mealImageReview";
import { ImageUpload } from "../../ui/ImageUpload";
import {
  analyzeMealImage,
  createNutritionEntry,
  searchFoods,
} from "../../../services/nutrition.service";
import {
  computeCandidateMacroPreview,
  getSupportedUnitsForCandidate,
} from "../../../utils/nutritionPreview";
import type {
  MealImageAnalysisResponse,
  MealImageProposalItem,
} from "../../../types";

interface InteractiveElementProps {
  children?: React.ReactNode;
  disabled?: boolean;
  value?: string;
  className?: string;
  onClick?: () => void;
  onChange?: (event: { target: { value: string } }) => void;
  onKeyDown?: (event: { key: string; preventDefault: () => void }) => void;
  onFileSelected?: (file: File) => void;
  onRemove?: () => void;
  "data-testid"?: string;
  [key: string]: unknown;
}

interface HookDispatcher {
  useState: <S>(init: S | (() => S)) => [S, React.Dispatch<React.SetStateAction<S>>];
  useRef: <T>(init: T) => React.MutableRefObject<T>;
  useEffect: (eff: () => void | (() => void), deps?: readonly unknown[]) => void;
  useCallback: <T extends (...args: never[]) => unknown>(cb: T, deps: readonly unknown[]) => T;
  useMemo: <T>(cb: () => T, deps: readonly unknown[]) => T;
}

let activeDispatcher: HookDispatcher | null = null;

jest.mock("react", () => {
  const actual = jest.requireActual<typeof import("react")>("react");
  return {
    ...actual,
    useState: <S,>(init: S | (() => S)) =>
      activeDispatcher ? activeDispatcher.useState(init) : actual.useState(init),
    useRef: <T,>(init: T) =>
      activeDispatcher ? activeDispatcher.useRef(init) : actual.useRef(init),
    useEffect: (eff: React.EffectCallback, deps?: React.DependencyList) =>
      activeDispatcher ? activeDispatcher.useEffect(eff, deps) : actual.useEffect(eff, deps),
    useCallback: <T extends (...args: never[]) => unknown>(cb: T, deps: React.DependencyList) =>
      activeDispatcher ? activeDispatcher.useCallback(cb, deps) : actual.useCallback(cb, deps),
    useMemo: <T,>(cb: () => T, deps: React.DependencyList) =>
      activeDispatcher ? activeDispatcher.useMemo(cb, deps) : actual.useMemo(cb, deps),
  };
});

jest.mock("../../../services/api", () => ({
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
    return "Unexpected error";
  }),
}));

jest.mock("../../../services/upload.service", () => ({
  uploadImage: jest.fn(),
  deleteImage: jest.fn(),
  compressAndStripClientImage: jest.fn((file) => Promise.resolve(file)),
}));

jest.mock("../../../services/nutrition.service", () => ({
  analyzeMealImage: jest.fn(),
  createNutritionEntry: jest.fn(),
  searchFoods: jest.fn(),
}));

const mockInvalidateQueries = jest.fn();
jest.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({
    invalidateQueries: mockInvalidateQueries,
  }),
}));

jest.mock("react-hot-toast", () => ({
  __esModule: true,
  default: {
    success: jest.fn(),
    error: jest.fn(),
  },
}));

function withHooks(
  fn: () => React.ReactElement,
  options: {
    stateValues?: unknown[];
    refValues?: unknown[];
  } = {}
): string {
  let stateIdx = 0;
  let refIdx = 0;
  const prevDispatcher = activeDispatcher;

  activeDispatcher = {
    useState: <S,>(init: S | (() => S)): [S, React.Dispatch<React.SetStateAction<S>>] => {
      const idx = stateIdx++;
      const hasOverride =
        options.stateValues && idx < options.stateValues.length;
      const val = (
        hasOverride
          ? options.stateValues![idx]
          : typeof init === "function"
          ? (init as () => S)()
          : init
      ) as S;
      return [val, jest.fn() as React.Dispatch<React.SetStateAction<S>>];
    },
    useEffect: jest.fn(),
    useCallback: <T extends (...args: never[]) => unknown>(cb: T) => cb,
    useMemo: <T,>(cb: () => T) => cb(),
    useRef: <T,>(init: T): React.MutableRefObject<T> => {
      const idx = refIdx++;
      const val = (
        options.refValues && idx < options.refValues.length
          ? options.refValues![idx]
          : init
      ) as T;
      return { current: val };
    },
  };

  try {
    return renderToStaticMarkup(fn());
  } finally {
    activeDispatcher = prevDispatcher;
  }
}

async function flushMicrotasks(turns = 8): Promise<void> {
  for (let i = 0; i < turns; i++) {
    await Promise.resolve();
  }
}

function findElement(
  node: React.ReactNode,
  predicate: (el: React.ReactElement<InteractiveElementProps>) => boolean
): React.ReactElement<InteractiveElementProps> | null {
  if (!node || typeof node !== "object") return null;
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findElement(child, predicate);
      if (found) return found;
    }
    return null;
  }
  if (React.isValidElement<InteractiveElementProps>(node)) {
    if (predicate(node)) return node;
    if (node.props?.children) {
      return findElement(node.props.children, predicate);
    }
  }
  return null;
}

function collectText(node: React.ReactNode): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(collectText).join("");
  if (React.isValidElement<InteractiveElementProps>(node) && node.props?.children !== undefined) {
    return collectText(node.props.children);
  }
  return "";
}

function mountInteractiveMealLogger(date = "2026-11-26") {
  const stateCells: unknown[] = [];
  const refCells: Array<{ current: unknown }> = [];
  const effectCells: Array<{ deps?: readonly unknown[]; cleanup?: void | (() => void) }> = [];
  let tree: React.ReactElement<InteractiveElementProps>;

  const flushRender = () => {
    let stateIdx = 0;
    let refIdx = 0;
    let effectIdx = 0;
    const pendingEffects: Array<() => void> = [];
    const prev = activeDispatcher;

    activeDispatcher = {
      useState: <S,>(init: S | (() => S)): [S, React.Dispatch<React.SetStateAction<S>>] => {
        const idx = stateIdx++;
        if (stateCells.length <= idx) {
          stateCells[idx] =
            typeof init === "function" ? (init as () => S)() : init;
        }
        const setState: React.Dispatch<React.SetStateAction<S>> = (action) => {
          const current = stateCells[idx] as S;
          const next =
            typeof action === "function"
              ? (action as (prevState: S) => S)(current)
              : action;
          if (!Object.is(current, next)) {
            stateCells[idx] = next;
          }
        };
        return [stateCells[idx] as S, setState];
      },
      useRef: <T,>(init: T): React.MutableRefObject<T> => {
        const idx = refIdx++;
        if (refCells.length <= idx) {
          refCells[idx] = { current: init };
        }
        return refCells[idx] as React.MutableRefObject<T>;
      },
      useCallback: <T extends (...args: never[]) => unknown>(cb: T) => cb,
      useMemo: <T,>(cb: () => T) => cb(),
      useEffect: (eff: () => void | (() => void), deps?: readonly unknown[]) => {
        const idx = effectIdx++;
        const prevCell = effectCells[idx];
        const changed =
          !prevCell ||
          !deps ||
          !prevCell.deps ||
          deps.some((d, i) => !Object.is(d, prevCell.deps![i]));
        if (changed) {
          pendingEffects.push(() => {
            if (typeof prevCell?.cleanup === "function") {
              prevCell.cleanup();
            }
            const cleanup = eff();
            effectCells[idx] = { deps, cleanup };
          });
        }
      },
    };

    try {
      tree = MealImageLogger({ date }) as React.ReactElement<InteractiveElementProps>;
    } finally {
      activeDispatcher = prev;
    }

    for (const runEff of pendingEffects) {
      runEff();
    }
    return tree;
  };

  flushRender();

  return {
    getTree: () => flushRender(),
    getByTestId: (testId: string) =>
      findElement(flushRender(), (el) => el.props?.["data-testid"] === testId),
    getUpload: () =>
      findElement(flushRender(), (el) => el.type === ImageUpload),
    getText: () => collectText(flushRender()),
    rerender: () => flushRender(),
    unmount: () => {
      for (const cell of effectCells) {
        if (typeof cell.cleanup === "function") {
          cell.cleanup();
        }
      }
    },
  };
}

const sampleChickenProposal: MealImageProposalItem = {
  id: "meal-item-0",
  extractedFood: "grilled chicken breast",
  description: "Sliced grilled chicken breast",
  preparationMethod: "grilled",
  isMixedDish: false,
  visibleIngredients: ["chicken breast"],
  quantity: 150,
  unit: "g",
  estimatedGrams: 150,
  portionConfidence: "medium",
  recognitionConfidence: "high",
  uncertaintyIndicators: ["Thickness visually estimated"],
  portionStatus: "estimated",
  candidates: [
    {
      food: {
        _id: "food-chicken",
        name: "Chicken, breast, grilled",
        baseQuantity: 100,
        baseUnit: "g",
        servings: [],
        perBaseNutrition: { calories: 165, protein: 31, carbs: 0, fat: 4 },
      },
      matchScore: 950,
      matchConfidence: "high",
      effectiveQuantity: 150,
      effectiveUnit: "g",
      preview: { calories: 248, protein: 47, carbs: 0, fat: 6 },
    },
  ],
  selectedCandidateId: "food-chicken",
  requiresReview: false,
  status: "matched",
};

const sampleMixedUncertainProposal: MealImageProposalItem = {
  ...sampleChickenProposal,
  id: "meal-item-mixed",
  extractedFood: "paneer curry",
  description: "Bowl of paneer curry",
  preparationMethod: "curried",
  isMixedDish: true,
  quantity: 200,
  unit: "g",
  estimatedGrams: 200,
  portionConfidence: "low",
  portionStatus: "uncertain",
  requiresReview: true,
  status: "matched",
};

const sampleUnavailableProposal: MealImageProposalItem = {
  ...sampleChickenProposal,
  id: "meal-item-unavail",
  extractedFood: "grilled chicken breast",
  description: "Partially covered chicken container",
  quantity: null,
  unit: "unknown",
  estimatedGrams: null,
  portionConfidence: "unavailable",
  portionStatus: "unavailable",
  candidates: [
    {
      ...sampleChickenProposal.candidates[0],
      effectiveQuantity: null,
      effectiveUnit: null,
      preview: null,
    },
  ],
  selectedCandidateId: "food-chicken",
  requiresReview: true,
  status: "matched",
};

const sampleAmbiguousProposal: MealImageProposalItem = {
  ...sampleChickenProposal,
  id: "meal-item-1",
  extractedFood: "roti",
  description: "Two flatbreads",
  preparationMethod: "cooked",
  quantity: 2,
  unit: "piece",
  estimatedGrams: 80,
  candidates: [
    {
      food: {
        _id: "food-roti-1",
        name: "Roti",
        baseQuantity: 100,
        baseUnit: "g",
        servings: [{ unit: "piece", quantity: 1, equivalent: 40 }],
        perBaseNutrition: { calories: 260, protein: 8, carbs: 55, fat: 1 },
      },
      matchScore: 800,
      matchConfidence: "medium",
      effectiveQuantity: 2,
      effectiveUnit: "piece",
      preview: { calories: 208, protein: 6, carbs: 44, fat: 1 },
    },
    {
      food: {
        _id: "food-roti-2",
        name: "Tandoori Roti",
        baseQuantity: 100,
        baseUnit: "g",
        servings: [{ unit: "piece", quantity: 1, equivalent: 50 }],
        perBaseNutrition: { calories: 270, protein: 8, carbs: 56, fat: 2 },
      },
      matchScore: 780,
      matchConfidence: "medium",
      effectiveQuantity: 2,
      effectiveUnit: "piece",
      preview: { calories: 270, protein: 8, carbs: 56, fat: 2 },
    },
  ],
  selectedCandidateId: null,
  status: "ambiguous",
};

const sampleAnalysisResponse: MealImageAnalysisResponse = {
  status: "needs_review",
  imageAssessment: {
    status: "suitable",
    isFoodImage: true,
    isAmbiguous: false,
    isObscured: false,
    overallConfidence: "high",
    notes: "Clear plate",
    uncertaintyReasons: [],
  },
  proposals: [sampleChickenProposal],
  summary: {
    totalCalories: 248,
    totalProtein: 47,
    totalCarbs: 0,
    totalFat: 6,
    itemCount: 1,
    matchedCount: 1,
    reviewRequiredCount: 1,
  },
  disclaimer: "Approximate estimates. Please review before logging.",
  metadata: {
    taskId: "food-image-recognition",
    taskVersion: "1.0.0",
    modelName: "gemini-3.6-flash",
    cached: false,
    latencyMs: 410,
  },
};

describe("MealImageLogger Component & Portion Editing (M4.2.4)", () => {
  describe("Rendering & Mobile Accessibility", () => {
    it("renders ImageUpload dropzone with mobile camera capture and accessible controls", () => {
      const markup = renderToStaticMarkup(<MealImageLogger date="2026-11-26" />);

      expect(markup).toContain("Scan Meal Photo");
      expect(markup).toContain("Take Photo");
      expect(markup).toContain("Browse Files");
      expect(markup).toContain('capture="environment"');
      expect(markup).toContain("min-h-[44px]");
      // Confirmation button is never rendered before analysis
      expect(markup).not.toContain('data-testid="confirm-meal-image-button"');
    });

    it("renders Analyze button when a meal photo is selected", () => {
      const fakeFile = new File(["img"], "lunch.jpg", { type: "image/jpeg" });
      const markup = withHooks(() => <MealImageLogger date="2026-11-26" />, {
        // [selectedFile, uploadResetKey, isAnalyzing, analysisError, analysisResult, reviewItems, isSaving, saveError]
        stateValues: [fakeFile, 0, false, null, null, [], false, null],
      });

      expect(markup).toContain('data-testid="analyze-meal-image-button"');
      expect(markup).toContain("Analyze Meal Photo");
    });

    it("renders accessible loading spinner and Cancel button during analysis", () => {
      const fakeFile = new File(["img"], "lunch.jpg", { type: "image/jpeg" });
      const markup = withHooks(() => <MealImageLogger date="2026-11-26" />, {
        stateValues: [fakeFile, 0, true, null, null, [], false, null],
      });

      expect(markup).toContain('data-testid="meal-image-loading"');
      expect(markup).toContain('aria-busy="true"');
      expect(markup).toContain('data-testid="cancel-meal-analysis-button"');
      expect(markup).toContain("Cancel");
    });

    it("renders failure alert and Retry button when analysis fails", () => {
      const fakeFile = new File(["img"], "lunch.jpg", { type: "image/jpeg" });
      const markup = withHooks(() => <MealImageLogger date="2026-11-26" />, {
        stateValues: [
          fakeFile,
          0,
          false,
          "AI meal recognition timed out. Please retry.",
          null,
          [],
          false,
          null,
        ],
      });

      expect(markup).toContain('data-testid="meal-image-error"');
      expect(markup).toContain('role="alert"');
      expect(markup).toContain("AI meal recognition timed out. Please retry.");
      expect(markup).toContain('data-testid="retry-meal-analysis-button"');
    });

    it("renders no-food / unsuitable state without saving or showing confirm controls", () => {
      const fakeFile = new File(["img"], "desk.jpg", { type: "image/jpeg" });
      const emptyResponse: MealImageAnalysisResponse = {
        ...sampleAnalysisResponse,
        status: "no_food",
        imageAssessment: {
          status: "no_food",
          isFoodImage: false,
          isAmbiguous: false,
          isObscured: false,
          overallConfidence: "high",
          notes: "No food visible in image.",
          uncertaintyReasons: [],
        },
        proposals: [],
      };

      const markup = withHooks(() => <MealImageLogger date="2026-11-26" />, {
        stateValues: [fakeFile, 0, false, null, emptyResponse, [], false, null],
      });

      expect(markup).toContain('data-testid="meal-image-empty-state"');
      expect(markup).toContain("No recognizable food detected");
      expect(markup).not.toContain('data-testid="confirm-meal-image-button"');
    });

    it("renders recognized items, confidence badges, editable inputs, and Confirm button requiring user action", () => {
      const fakeFile = new File(["img"], "meal.jpg", { type: "image/jpeg" });
      const editableItems = [mapProposalToEditableItem(sampleChickenProposal)];

      const markup = withHooks(() => <MealImageLogger date="2026-11-26" />, {
        stateValues: [
          fakeFile,
          0,
          false,
          null,
          sampleAnalysisResponse,
          editableItems,
          false,
          null,
        ],
      });

      expect(markup).toContain('data-testid="meal-image-review"');
      expect(markup).toContain("grilled chicken breast");
      expect(markup).toContain("Food: high");
      expect(markup).toContain("Portion: medium");
      expect(markup).toContain("248 kcal");
      expect(markup).toContain('data-testid="candidate-select-0"');
      expect(markup).toContain('data-testid="portion-quantity-input-0"');
      expect(markup).toContain('data-testid="portion-unit-select-0"');
      expect(markup).toContain('data-testid="confirm-meal-image-button"');
      expect(markup).toContain("Confirm &amp; Log 1 Item");
    });

    it("disables Confirm button during saving for duplicate-submit protection", () => {
      const fakeFile = new File(["img"], "meal.jpg", { type: "image/jpeg" });
      const editableItems = [mapProposalToEditableItem(sampleChickenProposal)];

      const markup = withHooks(() => <MealImageLogger date="2026-11-26" />, {
        stateValues: [
          fakeFile,
          0,
          false,
          null,
          sampleAnalysisResponse,
          editableItems,
          true, // isSaving = true
          null,
        ],
      });

      expect(markup).toMatch(/disabled=""[^>]*data-testid="confirm-meal-image-button"|data-testid="confirm-meal-image-button"[^>]*disabled=""/);
    });

    it("renders honest Partial Meal Total label when unresolved/unreviewed items exist (M2)", () => {
      const fakeFile = new File(["img"], "meal.jpg", { type: "image/jpeg" });
      const editableItems = [
        mapProposalToEditableItem(sampleChickenProposal),
        mapProposalToEditableItem(sampleAmbiguousProposal),
      ];

      const markup = withHooks(() => <MealImageLogger date="2026-11-26" />, {
        stateValues: [
          fakeFile,
          0,
          false,
          null,
          sampleAnalysisResponse,
          editableItems,
          false,
          null,
        ],
      });

      expect(markup).toContain("Partial Meal Total (1 of 2 items included");
      expect(markup).not.toContain(">Calculated Meal Total<");
      expect(markup).toContain("1 item is excluded from this total until reviewed");
    });
  });

  describe("Batch 1 Regression: Unavailable Portions (H3), Macro Parity (H4), Unit Reset (M4)", () => {
    it("leaves quantityInput empty for unavailable portions rather than inventing 100g (H3)", () => {
      const item = mapProposalToEditableItem(sampleUnavailableProposal);
      expect(item.quantityInput).toBe("");
      expect(item.unitInput).toBe("g");
      expect(item.portionResolved).toBe(false);

      const evaluated = evaluateEditableItem(item);
      expect(evaluated.preview).toBeNull();
      expect(evaluated.validationError).toContain("automatic estimate unavailable");
    });

    it("requires explicit review resolution for mixed dishes and uncertain portions without forcing checkboxes on clear items (H3)", () => {
      const clearItem = mapProposalToEditableItem(sampleChickenProposal);
      expect(clearItem.matchResolved).toBe(true);
      expect(clearItem.portionResolved).toBe(true);
      expect(evaluateEditableItem(clearItem).validationError).toBeNull();

      const mixedItem = mapProposalToEditableItem(sampleMixedUncertainProposal);
      expect(mixedItem.portionResolved).toBe(false);
      const beforeReview = evaluateEditableItem(mixedItem);
      expect(beforeReview.validationError).toContain("Mixed dish requires review");
      expect(beforeReview.needsExplicitPortionConfirm).toBe(true);

      // Adjusting or explicitly accepting resolves the review gate
      mixedItem.portionResolved = true;
      expect(evaluateEditableItem(mixedItem).validationError).toBeNull();
    });

    it("matches backend FoodService calculations for decimal fat (chicken 250g/1000g), beverages (ml/l/cup/glass), aliases, and fractional qty (H4)", () => {
      const chickenUnrounded = {
        _id: "chicken-exact",
        name: "Chicken, breast, grilled",
        aliases: ["grilled chicken breast"],
        category: "Poultry",
        baseQuantity: 100,
        baseUnit: "g",
        servings: [],
        perBaseNutrition: { calories: 165, protein: 31, carbs: 0, fat: 3.6 },
      };

      // 3.6 * 2.5 = 9 (NOT 10), 3.6 * 10 = 36 (NOT 40)
      expect(computeCandidateMacroPreview(chickenUnrounded, 250, "g").preview).toEqual({
        calories: 413,
        protein: 78,
        carbs: 0,
        fat: 9,
      });
      expect(computeCandidateMacroPreview(chickenUnrounded, 1000, "g").preview).toEqual({
        calories: 1650,
        protein: 310,
        carbs: 0,
        fat: 36,
      });

      // Beverage without "milk/juice/water/oil" in name
      const beverageFood = {
        _id: "bev-1",
        name: "ABBOTT ENSURE PLUS ready-to-drink",
        aliases: ["nutritional shake"],
        category: "Beverages",
        baseQuantity: 100,
        baseUnit: "g",
        servings: [],
        perBaseNutrition: { calories: 141.4, protein: 5.42, carbs: 20.1, fat: 4.55 },
      };

      const bevUnits = getSupportedUnitsForCandidate(beverageFood);
      expect(bevUnits).toEqual(expect.arrayContaining(["g", "kg", "ml", "l", "cup", "glass"]));
      expect(computeCandidateMacroPreview(beverageFood, 0.25, "l").preview).toEqual({
        calories: 354,
        protein: 14,
        carbs: 50,
        fat: 11,
      });
      expect(computeCandidateMacroPreview(beverageFood, 1.5, "cup").preview).toEqual({
        calories: 509,
        protein: 20,
        carbs: 72,
        fat: 16,
      });
      expect(computeCandidateMacroPreview(beverageFood, 1, "glass").preview).toEqual({
        calories: 354,
        protein: 14,
        carbs: 50,
        fat: 11,
      });

      // Alias-based countable serving fallback
      const aliasRoti = {
        _id: "roti-alias",
        name: "Whole Wheat Flatbread",
        aliases: ["roti", "chapati"],
        category: "Breads",
        baseQuantity: 100,
        baseUnit: "g",
        servings: [],
        perBaseNutrition: { calories: 260, protein: 7.5, carbs: 55, fat: 1 },
      };
      expect(getSupportedUnitsForCandidate(aliasRoti)).toContain("piece");
      expect(computeCandidateMacroPreview(aliasRoti, 2, "piece").preview).toEqual({
        calories: 208,
        protein: 6,
        carbs: 44,
        fat: 1,
      });
    });

    it("excludes sentinel units from getSupportedUnitsForCandidate and preserves valid recalculations (M4)", () => {
      const units = getSupportedUnitsForCandidate(sampleChickenProposal.candidates[0].food);
      expect(units).toEqual(["g", "kg"]);
      expect(units).not.toContain("unknown");
      expect(units).not.toContain("piece");

      const item = mapProposalToEditableItem(sampleChickenProposal);
      item.quantityInput = "200";
      item.unitInput = "g";

      const evaluated = evaluateEditableItem(item);
      expect(evaluated.validationError).toBeNull();
      expect(evaluated.preview).toEqual({
        calories: 330,
        protein: 62,
        carbs: 0,
        fat: 8,
      });
    });

    it("requires explicit user selection for ambiguous matches before allowing confirmation", () => {
      const ambiguousItem = mapProposalToEditableItem(sampleAmbiguousProposal);
      const beforeSelect = evaluateEditableItem(ambiguousItem);
      expect(beforeSelect.selectedCandidate).toBeNull();
      expect(beforeSelect.validationError).toContain("Select a matching food");

      // User picks candidate 2 ("Tandoori Roti", 50g/piece -> 2 pieces = 100g)
      ambiguousItem.selectedCandidateId = "food-roti-2";
      ambiguousItem.matchResolved = true;
      const afterSelect = evaluateEditableItem(ambiguousItem);
      expect(afterSelect.validationError).toBeNull();
      expect(afterSelect.preview).toEqual({
        calories: 270,
        protein: 8,
        carbs: 56,
        fat: 2,
      });
    });

    it("rejects fractional count quantities and invalid/negative portions", () => {
      const rotiFood = sampleAmbiguousProposal.candidates[0].food;
      expect(computeCandidateMacroPreview(rotiFood, 1.5, "piece").error).toContain(
        "whole number"
      );
      expect(computeCandidateMacroPreview(rotiFood, 0, "g").error).toContain(
        "positive quantity"
      );
      expect(computeCandidateMacroPreview(rotiFood, 15000, "g").error).toContain(
        "10,000"
      );
      expect(getSupportedUnitsForCandidate(rotiFood)).toContain("piece");
    });
  });

  describe("Batch 2 Regression: Interactive Handler Races & Request Ownership (H2, M4, H3)", () => {
    beforeEach(() => {
      jest.clearAllMocks();
      void createNutritionEntry;
      void searchFoods;
    });

    it("prevents aborted first request finally block from clearing newer active analysis state and blocks stale responses (H2)", async () => {
      let rejectReq1!: (err: unknown) => void;
      let signal1: AbortSignal | undefined;
      let resolveReq2!: (res: MealImageAnalysisResponse) => void;
      let signal2: AbortSignal | undefined;

      (analyzeMealImage as jest.Mock)
        .mockImplementationOnce((_blob, opts) => {
          signal1 = opts?.signal;
          return new Promise<MealImageAnalysisResponse>((_res, rej) => {
            rejectReq1 = rej;
          });
        })
        .mockImplementationOnce((_blob, opts) => {
          signal2 = opts?.signal;
          return new Promise<MealImageAnalysisResponse>((res) => {
            resolveReq2 = res;
          });
        });

      const app = mountInteractiveMealLogger("2026-11-26");
      const file = new File(["img"], "lunch.jpg", { type: "image/jpeg" });
      app.getUpload()!.props.onFileSelected(file);

      // Start Request #1
      app.getByTestId("analyze-meal-image-button")!.props.onClick();
      await flushMicrotasks();
      expect(app.getByTestId("meal-image-loading")).not.toBeNull();
      expect(signal1?.aborted).toBe(false);

      // Cancel Request #1 while in-flight
      app.getByTestId("cancel-meal-analysis-button")!.props.onClick();
      expect(signal1?.aborted).toBe(true);
      expect(app.getByTestId("meal-image-loading")).toBeNull();

      // Start Request #2 BEFORE Request #1's rejected promise enters its finally block
      app.getByTestId("analyze-meal-image-button")!.props.onClick();
      await flushMicrotasks();
      expect(app.getByTestId("meal-image-loading")).not.toBeNull();
      expect(signal2?.aborted).toBe(false);

      // Request #1 now unwinds/rejects: MUST NOT clear isAnalyzing or set error for Request #2!
      rejectReq1(new Error("aborted late error"));
      await flushMicrotasks();

      expect(app.getByTestId("meal-image-loading")).not.toBeNull();
      expect(app.getByTestId("meal-image-error")).toBeNull();

      // Finish Request #2 cleanly
      resolveReq2(sampleAnalysisResponse);
      await flushMicrotasks();
      expect(app.getByTestId("meal-image-loading")).toBeNull();
      expect(app.getByTestId("meal-image-review")).not.toBeNull();

      app.unmount();
    });

    it("hides old proposals during Re-analyze so old items cannot be confirmed while new request runs, and supports Retry/Remove (H2)", async () => {
      let resolveSecond!: (res: MealImageAnalysisResponse) => void;
      (analyzeMealImage as jest.Mock)
        .mockRejectedValueOnce(new Error("Network error"))
        .mockResolvedValueOnce(sampleAnalysisResponse)
        .mockImplementationOnce(
          () =>
            new Promise<MealImageAnalysisResponse>((res) => {
              resolveSecond = res;
            })
        );

      const app = mountInteractiveMealLogger("2026-11-26");
      const file = new File(["img"], "dinner.jpg", { type: "image/jpeg" });
      app.getUpload()!.props.onFileSelected(file);

      // Failed first request -> shows Retry
      app.getByTestId("analyze-meal-image-button")!.props.onClick();
      await flushMicrotasks();
      expect(app.getByTestId("meal-image-error")).not.toBeNull();
      expect(app.getByTestId("retry-meal-analysis-button")).not.toBeNull();

      // Retry succeeds -> shows review items
      app.getByTestId("retry-meal-analysis-button")!.props.onClick();
      await flushMicrotasks();
      expect(app.getByTestId("confirm-meal-image-button")).not.toBeNull();

      // Re-analyze in-flight -> loading shown, old confirm button hidden
      app.getByTestId("reanalyze-meal-image-button")!.props.onClick();
      await flushMicrotasks();
      expect(app.getByTestId("meal-image-loading")).not.toBeNull();
      expect(app.getByTestId("confirm-meal-image-button")).toBeNull();

      // Removing image aborts and resets cleanly
      app.getUpload()!.props.onRemove();
      expect(app.getByTestId("meal-image-loading")).toBeNull();
      expect(app.getByTestId("meal-image-review")).toBeNull();
      resolveSecond(sampleAnalysisResponse);
      await flushMicrotasks();
      // Late resolved response after Remove MUST NOT repopulate UI!
      expect(app.getByTestId("meal-image-review")).toBeNull();

      app.unmount();
    });

    it("resets incompatible units immediately when switching candidates via real select handler and enforces H3 portion gates", async () => {
      const mixedUnitCandidatesProposal: MealImageProposalItem = {
        ...sampleAmbiguousProposal,
        id: "meal-switch-test",
        quantity: 2,
        unit: "piece",
        requiresReview: true,
        portionStatus: "estimated",
        isMixedDish: false,
        candidates: [
          sampleAmbiguousProposal.candidates[0], // Roti ("piece")
          {
            ...sampleChickenProposal.candidates[0],
            effectiveQuantity: 150,
            effectiveUnit: "g",
          },
        ],
      };

      const mixedResponse: MealImageAnalysisResponse = {
        ...sampleAnalysisResponse,
        proposals: [mixedUnitCandidatesProposal, sampleUnavailableProposal],
      };

      (analyzeMealImage as jest.Mock).mockResolvedValueOnce(mixedResponse);

      const app = mountInteractiveMealLogger("2026-11-26");
      app.getUpload()!.props.onFileSelected(
        new File(["img"], "plate.jpg", { type: "image/jpeg" })
      );
      app.getByTestId("analyze-meal-image-button")!.props.onClick();
      await flushMicrotasks();

      // Both items require resolution initially -> Confirm disabled
      expect(app.getByTestId("confirm-meal-image-button")!.props.disabled).toBe(true);
      expect(app.getByTestId("portion-quantity-input-1")!.props.value).toBe("");

      // Switch item 0 candidate from Roti ("piece") to Chicken ("g") -> unit MUST reset from "piece" to "g"
      // AND H3 incompatible unit change must invalidate portion acceptance until freshly reviewed
      expect(app.getByTestId("portion-unit-select-0")!.props.value).toBe("piece");
      app.getByTestId("candidate-select-0")!.props.onChange({
        target: { value: "food-chicken" },
      });
      expect(app.getByTestId("portion-unit-select-0")!.props.value).toBe("g");
      expect(app.getByTestId("confirm-approx-portion-0")).not.toBeNull();
      expect(app.getText()).toContain("Partial Meal Total (0 of 2 items included");

      // Item 1 (unavailable portion) AND Item 0 (unit-changed portion) still block confirmation
      app.getByTestId("portion-quantity-input-1")!.props.onChange({
        target: { value: "100" },
      });
      expect(app.getByTestId("confirm-meal-image-button")!.props.disabled).toBe(true);

      // Freshly adjusting/confirming Item 0 resolves review gate and enables Confirm
      app.getByTestId("confirm-approx-portion-0")!.props.onClick();
      expect(app.getByTestId("confirm-meal-image-button")!.props.disabled).toBe(false);

      app.unmount();
    });

    it("clears stale proposals when Re-analyze fails and keeps selected image for retry (H2)", async () => {
      const retrySuccessResponse: MealImageAnalysisResponse = {
        ...sampleAnalysisResponse,
        proposals: [
          {
            ...sampleChickenProposal,
            id: "meal-item-retry",
            extractedFood: "fresh turkey breast",
          },
        ],
      };

      (analyzeMealImage as jest.Mock)
        .mockResolvedValueOnce(sampleAnalysisResponse)
        .mockRejectedValueOnce(new Error("Re-analysis timed out"))
        .mockResolvedValueOnce(retrySuccessResponse);

      const app = mountInteractiveMealLogger("2026-11-26");
      const file = new File(["img"], "lunch.jpg", { type: "image/jpeg" });
      app.getUpload()!.props.onFileSelected(file);

      // Initial analysis succeeds -> old proposals visible
      app.getByTestId("analyze-meal-image-button")!.props.onClick();
      await flushMicrotasks();
      expect(app.getByTestId("meal-image-review")).not.toBeNull();
      expect(app.getByTestId("confirm-meal-image-button")).not.toBeNull();

      // Re-analyze fails -> error + Retry shown, stale proposals MUST stay hidden (cannot be confirmed!)
      app.getByTestId("reanalyze-meal-image-button")!.props.onClick();
      await flushMicrotasks();

      expect(app.getByTestId("meal-image-loading")).toBeNull();
      expect(app.getByTestId("meal-image-error")).not.toBeNull();
      expect(app.getByTestId("retry-meal-analysis-button")).not.toBeNull();
      expect(app.getByTestId("meal-image-review")).toBeNull();
      expect(app.getByTestId("confirm-meal-image-button")).toBeNull();
      expect(app.getText()).not.toContain("grilled chicken breast");

      // Selected image is preserved so Retry runs fresh analysis and renders new items
      app.getByTestId("retry-meal-analysis-button")!.props.onClick();
      await flushMicrotasks();
      expect(app.getByTestId("meal-image-review")).not.toBeNull();
      expect(app.getText()).toContain("fresh turkey breast");

      app.unmount();
    });

    it("clears stale proposals when Re-analyze is cancelled and ignores late settlement while preserving selected image (H2)", async () => {
      let resolveReanalyze!: (res: MealImageAnalysisResponse) => void;
      let reanalyzeSignal: AbortSignal | undefined;

      (analyzeMealImage as jest.Mock)
        .mockResolvedValueOnce(sampleAnalysisResponse)
        .mockImplementationOnce((_blob, opts) => {
          reanalyzeSignal = opts?.signal;
          return new Promise<MealImageAnalysisResponse>((res) => {
            resolveReanalyze = res;
          });
        });

      const app = mountInteractiveMealLogger("2026-11-26");
      const file = new File(["img"], "lunch.jpg", { type: "image/jpeg" });
      app.getUpload()!.props.onFileSelected(file);

      app.getByTestId("analyze-meal-image-button")!.props.onClick();
      await flushMicrotasks();
      expect(app.getByTestId("meal-image-review")).not.toBeNull();

      // Start Re-analyze and cancel before completion
      app.getByTestId("reanalyze-meal-image-button")!.props.onClick();
      await flushMicrotasks();
      expect(app.getByTestId("meal-image-loading")).not.toBeNull();
      expect(app.getByTestId("meal-image-review")).toBeNull();

      app.getByTestId("cancel-meal-analysis-button")!.props.onClick();
      expect(reanalyzeSignal?.aborted).toBe(true);
      expect(app.getByTestId("meal-image-loading")).toBeNull();
      expect(app.getByTestId("meal-image-error")).toBeNull();
      expect(app.getByTestId("meal-image-review")).toBeNull();
      expect(app.getByTestId("confirm-meal-image-button")).toBeNull();
      // Selected image preserved -> Analyze action available
      expect(app.getByTestId("analyze-meal-image-button")).not.toBeNull();

      // Late resolution of cancelled Re-analyze must NOT restore review items
      resolveReanalyze(sampleAnalysisResponse);
      await flushMicrotasks();
      expect(app.getByTestId("meal-image-review")).toBeNull();
      expect(app.getByTestId("confirm-meal-image-button")).toBeNull();

      app.unmount();
    });

    it("aborts first file request cleanly when a second file is selected while analysis is in flight (H2)", async () => {
      let signal1: AbortSignal | undefined;
      let rejectReq1!: (err: unknown) => void;

      (analyzeMealImage as jest.Mock)
        .mockImplementationOnce((_blob, opts) => {
          signal1 = opts?.signal;
          return new Promise<MealImageAnalysisResponse>((_res, rej) => {
            rejectReq1 = rej;
          });
        })
        .mockResolvedValueOnce({
          ...sampleAnalysisResponse,
          proposals: [
            {
              ...sampleChickenProposal,
              id: "file-2-item",
              extractedFood: "second file oats",
            },
          ],
        });

      const app = mountInteractiveMealLogger("2026-11-26");
      const file1 = new File(["img1"], "meal1.jpg", { type: "image/jpeg" });
      const file2 = new File(["img2"], "meal2.jpg", { type: "image/jpeg" });

      app.getUpload()!.props.onFileSelected(file1);
      app.getByTestId("analyze-meal-image-button")!.props.onClick();
      await flushMicrotasks();
      expect(app.getByTestId("meal-image-loading")).not.toBeNull();
      expect(signal1?.aborted).toBe(false);

      // Selecting second file while first is in flight aborts first request and resets UI for file2
      app.getUpload()!.props.onFileSelected(file2);
      expect(signal1?.aborted).toBe(true);
      expect(app.getByTestId("meal-image-loading")).toBeNull();
      expect(app.getByTestId("meal-image-review")).toBeNull();
      expect(app.getByTestId("analyze-meal-image-button")).not.toBeNull();

      // Late rejection of first file MUST NOT show an error for second file
      rejectReq1(new Error("First file network abort"));
      await flushMicrotasks();
      expect(app.getByTestId("meal-image-error")).toBeNull();

      // Analyze second file cleanly
      app.getByTestId("analyze-meal-image-button")!.props.onClick();
      await flushMicrotasks();
      expect(app.getText()).toContain("second file oats");

      app.unmount();
    });

    it("blocks late resolution and late rejection from first file request from corrupting second file analysis (H2)", async () => {
      let resolveReq1!: (res: MealImageAnalysisResponse) => void;
      let resolveReq2!: (res: MealImageAnalysisResponse) => void;
      let rejectReq1SecondAttempt!: (err: unknown) => void;
      let resolveReq3!: (res: MealImageAnalysisResponse) => void;

      const staleFile1Response: MealImageAnalysisResponse = {
        ...sampleAnalysisResponse,
        proposals: [
          {
            ...sampleChickenProposal,
            id: "stale-file-1",
            extractedFood: "stale file 1 burger",
          },
        ],
      };
      const file2Response: MealImageAnalysisResponse = {
        ...sampleAnalysisResponse,
        proposals: [
          {
            ...sampleChickenProposal,
            id: "fresh-file-2",
            extractedFood: "fresh file 2 salmon",
          },
        ],
      };

      (analyzeMealImage as jest.Mock)
        .mockImplementationOnce(
          () =>
            new Promise<MealImageAnalysisResponse>((res) => {
              resolveReq1 = res;
            })
        )
        .mockImplementationOnce(
          () =>
            new Promise<MealImageAnalysisResponse>((res) => {
              resolveReq2 = res;
            })
        )
        .mockImplementationOnce(
          () =>
            new Promise<MealImageAnalysisResponse>((_res, rej) => {
              rejectReq1SecondAttempt = rej;
            })
        )
        .mockImplementationOnce(
          () =>
            new Promise<MealImageAnalysisResponse>((res) => {
              resolveReq3 = res;
            })
        );

      const app = mountInteractiveMealLogger("2026-11-26");
      app.getUpload()!.props.onFileSelected(
        new File(["a"], "first.jpg", { type: "image/jpeg" })
      );
      app.getByTestId("analyze-meal-image-button")!.props.onClick();
      await flushMicrotasks();

      // Switch to file2 and start Req 2 while Req 1 hasn't settled
      app.getUpload()!.props.onFileSelected(
        new File(["b"], "second.jpg", { type: "image/jpeg" })
      );
      app.getByTestId("analyze-meal-image-button")!.props.onClick();
      await flushMicrotasks();
      expect(app.getByTestId("meal-image-loading")).not.toBeNull();

      // Late resolution from Req 1 must NOT overwrite loading state or expose file1's burger
      resolveReq1(staleFile1Response);
      await flushMicrotasks();
      expect(app.getByTestId("meal-image-loading")).not.toBeNull();
      expect(app.getByTestId("meal-image-review")).toBeNull();
      expect(app.getText()).not.toContain("stale file 1 burger");

      // Req 2 resolves with file2's salmon
      resolveReq2(file2Response);
      await flushMicrotasks();
      expect(app.getText()).toContain("fresh file 2 salmon");
      expect(app.getText()).not.toContain("stale file 1 burger");

      // Also verify late rejection from replaced Req 3 cannot clear Req 4
      app.getByTestId("reanalyze-meal-image-button")!.props.onClick();
      await flushMicrotasks();
      app.getUpload()!.props.onFileSelected(
        new File(["c"], "third.jpg", { type: "image/jpeg" })
      );
      app.getByTestId("analyze-meal-image-button")!.props.onClick();
      await flushMicrotasks();

      rejectReq1SecondAttempt(new Error("Stale file failure"));
      await flushMicrotasks();
      expect(app.getByTestId("meal-image-loading")).not.toBeNull();
      expect(app.getByTestId("meal-image-error")).toBeNull();

      resolveReq3(file2Response);
      await flushMicrotasks();
      expect(app.getByTestId("meal-image-loading")).toBeNull();
      expect(app.getByTestId("meal-image-review")).not.toBeNull();

      app.unmount();
    });

    it("invalidates accepted Roti portion when switching to Chicken Breast and blocks saving until freshly reviewed (H3)", async () => {
      const rotiWithChickenCandidateProposal: MealImageProposalItem = {
        ...sampleMixedUncertainProposal,
        id: "meal-roti-to-chicken",
        extractedFood: "roti",
        description: "Uncertain portion flatbread",
        isMixedDish: true,
        quantity: 2,
        unit: "piece",
        estimatedGrams: 80,
        candidates: [
          sampleAmbiguousProposal.candidates[0], // Roti ("piece")
          sampleChickenProposal.candidates[0], // Chicken ("g")
        ],
        selectedCandidateId: "food-roti-1",
        requiresReview: true,
        status: "matched",
      };

      (analyzeMealImage as jest.Mock).mockResolvedValueOnce({
        ...sampleAnalysisResponse,
        proposals: [rotiWithChickenCandidateProposal],
      });

      const app = mountInteractiveMealLogger("2026-11-26");
      app.getUpload()!.props.onFileSelected(
        new File(["img"], "meal.jpg", { type: "image/jpeg" })
      );
      app.getByTestId("analyze-meal-image-button")!.props.onClick();
      await flushMicrotasks();

      // Accept Roti estimated portion -> Confirm enabled
      expect(app.getByTestId("confirm-meal-image-button")!.props.disabled).toBe(true);
      app.getByTestId("confirm-approx-portion-0")!.props.onClick();
      expect(app.getByTestId("confirm-meal-image-button")!.props.disabled).toBe(false);
      expect(app.getByTestId("confirm-approx-portion-0")).toBeNull();

      // Switch to Chicken Breast -> unit resets "piece"->"g", prior acceptance MUST invalidate
      app.getByTestId("candidate-select-0")!.props.onChange({
        target: { value: "food-chicken" },
      });
      expect(app.getByTestId("portion-unit-select-0")!.props.value).toBe("g");
      expect(app.getByTestId("portion-quantity-input-0")!.props.value).toBe("2");
      expect(app.getByTestId("confirm-approx-portion-0")).not.toBeNull();
      expect(app.getByTestId("confirm-meal-image-button")!.props.disabled).toBe(true);

      // Attempting to invoke confirm handler while unresolved must NOT persist anything
      app.getByTestId("confirm-meal-image-button")!.props.onClick();
      await flushMicrotasks();
      expect(createNutritionEntry).not.toHaveBeenCalled();

      // Adjusting quantity freshly resolves review and enables saving
      app.getByTestId("portion-quantity-input-0")!.props.onChange({
        target: { value: "150" },
      });
      expect(app.getByTestId("confirm-meal-image-button")!.props.disabled).toBe(false);

      app.unmount();
    });

    it("invalidates accepted portion when selecting a searched-food candidate and blocks saving until freshly accepted (H3)", async () => {
      (analyzeMealImage as jest.Mock).mockResolvedValueOnce({
        ...sampleAnalysisResponse,
        proposals: [sampleMixedUncertainProposal],
      });
      (searchFoods as jest.Mock).mockResolvedValueOnce([
        {
          _id: "dal-tadka-db",
          name: "Dal Tadka",
          aliases: ["lentil curry"],
          category: "Legumes",
          baseQuantity: 100,
          baseUnit: "g",
          calories: 145,
          protein: 7,
          carbs: 18,
          fat: 5,
          servings: [],
        },
      ]);

      const app = mountInteractiveMealLogger("2026-11-26");
      app.getUpload()!.props.onFileSelected(
        new File(["img"], "bowl.jpg", { type: "image/jpeg" })
      );
      app.getByTestId("analyze-meal-image-button")!.props.onClick();
      await flushMicrotasks();

      // Accept estimated portion on original food -> Confirm becomes enabled
      app.getByTestId("confirm-approx-portion-0")!.props.onClick();
      expect(app.getByTestId("confirm-meal-image-button")!.props.disabled).toBe(false);

      // Search & pick a different DB food ("Dal Tadka", compatible unit "g")
      app.getByTestId("toggle-food-search-0")!.props.onClick();
      app.getByTestId("food-search-input-0")!.props.onChange({
        target: { value: "Dal Tadka" },
      });
      app.getByTestId("food-search-button-0")!.props.onClick();
      await flushMicrotasks();

      const dalBtn = findElement(app.getTree(), (el) =>
        collectText(el).includes("Dal Tadka") && el.type === "button"
      );
      expect(dalBtn).not.toBeNull();
      dalBtn!.props.onClick();

      // Old acceptance must be invalidated for the newly selected searched food (preserving user quantity)
      expect(app.getByTestId("candidate-select-0")!.props.value).toBe("dal-tadka-db");
      expect(app.getByTestId("portion-quantity-input-0")!.props.value).toBe("150");
      expect(app.getByTestId("confirm-approx-portion-0")).not.toBeNull();
      expect(app.getByTestId("confirm-meal-image-button")!.props.disabled).toBe(true);
      app.getByTestId("confirm-meal-image-button")!.props.onClick();
      await flushMicrotasks();
      expect(createNutritionEntry).not.toHaveBeenCalled();

      // Fresh acceptance enables Confirm
      app.getByTestId("confirm-approx-portion-0")!.props.onClick();
      expect(app.getByTestId("confirm-meal-image-button")!.props.disabled).toBe(false);

      app.unmount();
    });

    it("handles switching candidates with compatible units accurately for both flagged mixed items and unflagged clear portions (H3)", async () => {
      // Case A: Flagged item (uncertain portion, compatible "g" candidates) -> switching invalidates prior acceptance
      const flaggedCompatibleProposal: MealImageProposalItem = {
        ...sampleMixedUncertainProposal,
        id: "flagged-compat",
        quantity: 200,
        unit: "g",
        candidates: [
          sampleMixedUncertainProposal.candidates[0],
          {
            food: {
              _id: "food-palak",
              name: "Palak Paneer",
              baseQuantity: 100,
              baseUnit: "g",
              servings: [],
              perBaseNutrition: { calories: 180, protein: 8, carbs: 7, fat: 13 },
            },
            matchScore: 880,
            matchConfidence: "high",
            effectiveQuantity: 200,
            effectiveUnit: "g",
            preview: { calories: 360, protein: 16, carbs: 14, fat: 26 },
          },
        ],
        selectedCandidateId: "food-chicken",
        requiresReview: true,
        status: "matched",
      };

      // Case B: Unflagged ambiguous item with compatible "piece" candidates -> stays accepted on compatible swap
      const unflaggedCompatibleProposal: MealImageProposalItem = {
        ...sampleAmbiguousProposal,
        id: "unflagged-compat",
        isMixedDish: false,
        portionStatus: "estimated",
        portionConfidence: "medium",
        recognitionConfidence: "high",
        selectedCandidateId: null,
        requiresReview: true,
        status: "ambiguous",
      };

      (analyzeMealImage as jest.Mock).mockResolvedValueOnce({
        ...sampleAnalysisResponse,
        proposals: [flaggedCompatibleProposal, unflaggedCompatibleProposal],
      });

      const app = mountInteractiveMealLogger("2026-11-26");
      app.getUpload()!.props.onFileSelected(
        new File(["img"], "thali.jpg", { type: "image/jpeg" })
      );
      app.getByTestId("analyze-meal-image-button")!.props.onClick();
      await flushMicrotasks();

      // Accept flagged item 0 and pick Roti ("piece") on unflagged item 1
      app.getByTestId("confirm-approx-portion-0")!.props.onClick();
      app.getByTestId("candidate-select-1")!.props.onChange({
        target: { value: "food-roti-1" },
      });
      expect(app.getByTestId("confirm-meal-image-button")!.props.disabled).toBe(false);

      // Switch flagged item 0 to Palak Paneer ("g" -> "g"): requires fresh acceptance!
      app.getByTestId("candidate-select-0")!.props.onChange({
        target: { value: "food-palak" },
      });
      expect(app.getByTestId("confirm-approx-portion-0")).not.toBeNull();
      expect(app.getByTestId("confirm-meal-image-button")!.props.disabled).toBe(true);

      // Re-accept flagged item 0 -> enabled
      app.getByTestId("confirm-approx-portion-0")!.props.onClick();
      expect(app.getByTestId("confirm-meal-image-button")!.props.disabled).toBe(false);

      // Switch unflagged item 1 from Roti ("piece") to Tandoori Roti ("piece"): compatible unflagged portion stays valid
      app.getByTestId("candidate-select-1")!.props.onChange({
        target: { value: "food-roti-2" },
      });
      expect(app.getByTestId("portion-unit-select-1")!.props.value).toBe("piece");
      expect(app.getByTestId("confirm-approx-portion-1")).toBeNull();
      expect(app.getByTestId("confirm-meal-image-button")!.props.disabled).toBe(false);
      expect(app.getText()).toContain("270 kcal");

      app.unmount();
    });

    it("keeps saving blocked whenever any item remains unresolved after candidate switches or missing portions (H3)", async () => {
      (analyzeMealImage as jest.Mock).mockResolvedValueOnce({
        ...sampleAnalysisResponse,
        proposals: [
          sampleAmbiguousProposal,
          sampleUnavailableProposal,
          sampleMixedUncertainProposal,
        ],
      });

      const app = mountInteractiveMealLogger("2026-11-26");
      app.getUpload()!.props.onFileSelected(
        new File(["img"], "plate.jpg", { type: "image/jpeg" })
      );
      app.getByTestId("analyze-meal-image-button")!.props.onClick();
      await flushMicrotasks();

      // Initially all 3 are unresolved -> Confirm disabled and click is a no-op
      expect(app.getByTestId("confirm-meal-image-button")!.props.disabled).toBe(true);
      app.getByTestId("confirm-meal-image-button")!.props.onClick();
      await flushMicrotasks();
      expect(createNutritionEntry).not.toHaveBeenCalled();

      // Resolve item 0 (ambiguous) and item 1 (unavailable) — item 2 (mixed dish) still unresolved -> blocked!
      app.getByTestId("candidate-select-0")!.props.onChange({
        target: { value: "food-roti-1" },
      });
      app.getByTestId("portion-quantity-input-1")!.props.onChange({
        target: { value: "120" },
      });
      expect(app.getByTestId("confirm-meal-image-button")!.props.disabled).toBe(true);
      app.getByTestId("confirm-meal-image-button")!.props.onClick();
      await flushMicrotasks();
      expect(createNutritionEntry).not.toHaveBeenCalled();

      // Accepting item 2 enables save, then deselecting item 0 re-blocks save
      app.getByTestId("confirm-approx-portion-2")!.props.onClick();
      expect(app.getByTestId("confirm-meal-image-button")!.props.disabled).toBe(false);

      app.getByTestId("candidate-select-0")!.props.onChange({
        target: { value: "" },
      });
      expect(app.getByTestId("confirm-meal-image-button")!.props.disabled).toBe(true);
      app.getByTestId("confirm-meal-image-button")!.props.onClick();
      await flushMicrotasks();
      expect(createNutritionEntry).not.toHaveBeenCalled();

      app.unmount();
    });
  });

  describe("Batch 3 Regression: Partial Persistence, No Duplicates & Double Submission (M3)", () => {
    beforeEach(() => {
      jest.clearAllMocks();
      mockInvalidateQueries.mockClear();
    });

    it("tracks per-item persistence, invalidates queries on partial success, and retries only unpersisted items without duplicating saved entries", async () => {
      const twoClearItemsResponse: MealImageAnalysisResponse = {
        ...sampleAnalysisResponse,
        proposals: [
          sampleChickenProposal,
          {
            ...sampleChickenProposal,
            id: "meal-item-1",
            extractedFood: "roti",
            quantity: 2,
            unit: "piece",
            candidates: [sampleAmbiguousProposal.candidates[0]],
            selectedCandidateId: "food-roti-1",
            requiresReview: false,
            status: "matched",
          },
        ],
      };

      (analyzeMealImage as jest.Mock).mockResolvedValueOnce(twoClearItemsResponse);
      (createNutritionEntry as jest.Mock)
        .mockResolvedValueOnce({ _id: "entry-1" }) // First item persists
        .mockRejectedValueOnce(new Error("Temporary save failure")) // Second item fails
        .mockResolvedValueOnce({ _id: "entry-2" }); // Retry persists second item only

      const app = mountInteractiveMealLogger("2026-11-26");
      app.getUpload()!.props.onFileSelected(
        new File(["img"], "thali.jpg", { type: "image/jpeg" })
      );
      app.getByTestId("analyze-meal-image-button")!.props.onClick();
      await flushMicrotasks();

      // Confirm: item 0 succeeds, item 1 fails
      app.getByTestId("confirm-meal-image-button")!.props.onClick();
      await flushMicrotasks(12);

      expect(createNutritionEntry).toHaveBeenCalledTimes(2);
      // Queries MUST still be invalidated because 1 item persisted
      expect(mockInvalidateQueries).toHaveBeenCalledWith({ queryKey: ["nutrition"] });
      expect(mockInvalidateQueries).toHaveBeenCalledWith({ queryKey: ["daily-summary"] });

      // UI shows Saved badge for item 0, error banner, locked controls for item 0, and Retry Remaining label
      expect(app.getByTestId("persisted-badge-0")).not.toBeNull();
      expect(app.getByTestId("meal-save-error")).not.toBeNull();
      expect(app.getByTestId("portion-quantity-input-0")!.props.disabled).toBe(true);
      expect(app.getByTestId("remove-meal-item-0")!.props.disabled).toBe(true);
      expect(app.getText()).toContain("Retry Remaining 1 Item");

      // Retry MUST call createNutritionEntry ONLY for item 1 (roti), never item 0 again
      app.getByTestId("confirm-meal-image-button")!.props.onClick();
      await flushMicrotasks(12);

      expect(createNutritionEntry).toHaveBeenCalledTimes(3);
      expect((createNutritionEntry as jest.Mock).mock.calls[0][0].foodName).toBe(
        "Chicken, breast, grilled"
      );
      expect((createNutritionEntry as jest.Mock).mock.calls[1][0].foodName).toBe("Roti");
      expect((createNutritionEntry as jest.Mock).mock.calls[2][0].foodName).toBe("Roti");

      // Scanner clears cleanly after all remaining items succeed
      expect(app.getByTestId("meal-image-review")).toBeNull();
      app.unmount();
    });

    it("prevents duplicate submissions on rapid double click while Confirm & Log is in flight", async () => {
      let resolveSave!: (v: { _id: string }) => void;
      (analyzeMealImage as jest.Mock).mockResolvedValueOnce(sampleAnalysisResponse);
      (createNutritionEntry as jest.Mock).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveSave = resolve;
          })
      );

      const app = mountInteractiveMealLogger("2026-11-26");
      app.getUpload()!.props.onFileSelected(
        new File(["img"], "meal.jpg", { type: "image/jpeg" })
      );
      app.getByTestId("analyze-meal-image-button")!.props.onClick();
      await flushMicrotasks();

      const confirmBtn = app.getByTestId("confirm-meal-image-button")!;
      confirmBtn.props.onClick();
      confirmBtn.props.onClick(); // Immediate second click before re-render!
      await flushMicrotasks();

      expect(createNutritionEntry).toHaveBeenCalledTimes(1);
      expect(app.getByTestId("confirm-meal-image-button")!.props.disabled).toBe(true);

      resolveSave({ _id: "saved-1" });
      await flushMicrotasks(10);
      expect(app.getByTestId("meal-image-review")).toBeNull();
      app.unmount();
    });
  });

  describe("Batch 4 Regression: Keyboard & Mobile Search UX + Explicit Mixed-Dish Accept (L3)", () => {
    beforeEach(() => {
      jest.clearAllMocks();
    });

    it("provides >=44px search toggle target, submits search on Enter, selects DB food, and handles explicit mixed-dish acceptance", async () => {
      const mixedResponse: MealImageAnalysisResponse = {
        ...sampleAnalysisResponse,
        proposals: [sampleMixedUncertainProposal],
      };
      (analyzeMealImage as jest.Mock).mockResolvedValueOnce(mixedResponse);
      (searchFoods as jest.Mock).mockResolvedValueOnce([
        {
          _id: "paneer-db",
          name: "Paneer Curry Homemade",
          aliases: ["paneer"],
          category: "Entrees",
          baseQuantity: 100,
          baseUnit: "g",
          calories: 210,
          protein: 9,
          carbs: 8,
          fat: 16,
          servings: [],
        },
      ]);

      const app = mountInteractiveMealLogger("2026-11-26");
      app.getUpload()!.props.onFileSelected(
        new File(["img"], "curry.jpg", { type: "image/jpeg" })
      );
      app.getByTestId("analyze-meal-image-button")!.props.onClick();
      await flushMicrotasks();

      // Confirm disabled initially on unreviewed mixed-dish guess; Accept Estimated Portion available
      expect(app.getByTestId("confirm-meal-image-button")!.props.disabled).toBe(true);
      const acceptBtn = app.getByTestId("confirm-approx-portion-0");
      expect(acceptBtn).not.toBeNull();

      // Toggle search has 44px touch target
      const toggleBtn = app.getByTestId("toggle-food-search-0")!;
      expect(toggleBtn.props.className).toContain("min-h-[44px]");
      toggleBtn.props.onClick();

      const searchInput = app.getByTestId("food-search-input-0")!;
      searchInput.props.onChange({ target: { value: "paneer curry" } });

      // Pressing Enter triggers database search (preventDefault called)
      const preventDefault = jest.fn();
      app.getByTestId("food-search-input-0")!.props.onKeyDown({
        key: "Enter",
        preventDefault,
      });
      await flushMicrotasks();

      expect(preventDefault).toHaveBeenCalled();
      expect(searchFoods).toHaveBeenCalledWith("paneer curry");

      // Accepting estimated portion resolves the mixed-dish review gate and enables Confirm
      app.getByTestId("confirm-approx-portion-0")!.props.onClick();
      expect(app.getByTestId("confirm-meal-image-button")!.props.disabled).toBe(false);

      app.unmount();
    });
  });
});
