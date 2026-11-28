import React, { useState, useRef, useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import axios from "axios";
import {
  Camera,
  Check,
  AlertCircle,
  AlertTriangle,
  RefreshCw,
  Search,
  Sparkles,
  X,
  Info,
} from "lucide-react";
import toast from "react-hot-toast";
import { ImageUpload } from "../ui/ImageUpload";
import { compressAndStripClientImage } from "../../services/upload.service";
import {
  analyzeMealImage,
  createNutritionEntry,
  searchFoods,
} from "../../services/nutrition.service";
import { getErrorMessage } from "../../services/api";
import {
  computeCandidateMacroPreview,
  foodToCandidate,
  getSupportedUnitsForCandidate,
  isSentinelUnit,
} from "../../utils/nutritionPreview";
import type {
  DeterministicMacroPreview,
  FoodConfidenceLevel,
  MealImageAnalysisResponse,
  MealImageFoodCandidate,
  MealImageProposalItem,
  NutritionFood,
} from "../../types";

export interface EditableMealReviewItem extends MealImageProposalItem {
  quantityInput: string;
  unitInput: string;
  matchResolved: boolean;
  portionResolved: boolean;
  portionReviewRequired?: boolean;
  persisted?: boolean;
  searchQuery: string;
  searchResults: NutritionFood[];
  isSearching: boolean;
  showSearch: boolean;
  searchError: string | null;
}

export interface MealImageLoggerProps {
  date: string;
}

function getConfidenceBadgeClasses(level: FoodConfidenceLevel): string {
  switch (level) {
    case "high":
      return "bg-emerald-50 text-emerald-700 border-emerald-200";
    case "medium":
      return "bg-cyan-50 text-cyan-700 border-cyan-200";
    default:
      return "bg-amber-50 text-amber-700 border-amber-200";
  }
}

export function proposalNeedsPortionReview(proposal: MealImageProposalItem): boolean {
  return (
    proposal.portionStatus !== "estimated" ||
    proposal.isMixedDish ||
    proposal.portionConfidence === "low" ||
    proposal.portionConfidence === "uncertain" ||
    proposal.portionConfidence === "unavailable" ||
    proposal.recognitionConfidence === "low" ||
    proposal.recognitionConfidence === "uncertain" ||
    proposal.recognitionConfidence === "unavailable"
  );
}

export function mapProposalToEditableItem(
  proposal: MealImageProposalItem
): EditableMealReviewItem {
  const selectedCandidate = proposal.selectedCandidateId
    ? proposal.candidates.find((c) => c.food._id === proposal.selectedCandidateId)
    : undefined;

  const isUnavailablePortion =
    proposal.portionStatus === "unavailable" ||
    (selectedCandidate?.effectiveQuantity == null &&
      proposal.quantity == null &&
      proposal.estimatedGrams == null);

  // H3: Never substitute 100g or candidate baseQuantity when portion is unavailable.
  const rawQuantity = isUnavailablePortion
    ? null
    : selectedCandidate?.effectiveQuantity ?? proposal.quantity ?? null;

  const candidateForUnits = selectedCandidate ?? proposal.candidates[0];
  let initialUnit =
    selectedCandidate?.effectiveUnit ??
    (isSentinelUnit(proposal.unit)
      ? candidateForUnits?.food.baseUnit || "g"
      : proposal.unit);

  if (selectedCandidate) {
    const supported = getSupportedUnitsForCandidate(selectedCandidate.food);
    if (!supported.includes(initialUnit.trim().toLowerCase())) {
      initialUnit =
        selectedCandidate.effectiveUnit ||
        selectedCandidate.food.servings[0]?.unit ||
        selectedCandidate.food.baseUnit;
    }
  }

  const matchResolved =
    proposal.status === "matched" && proposal.selectedCandidateId !== null;
  const needsPortionReview = proposalNeedsPortionReview(proposal);
  const portionResolved =
    !isUnavailablePortion &&
    !(proposal.requiresReview && needsPortionReview);

  return {
    ...proposal,
    quantityInput: rawQuantity !== null ? String(rawQuantity) : "",
    unitInput: initialUnit,
    matchResolved,
    portionResolved,
    portionReviewRequired: needsPortionReview,
    persisted: false,
    searchQuery: "",
    searchResults: [],
    isSearching: false,
    showSearch: proposal.status === "not_found",
    searchError: null,
  };
}

function resolveCandidateSelectionState(
  item: EditableMealReviewItem,
  nextCandidateId: string,
  nextUnit: string,
  nextQuantity: string
): {
  requiresReview: boolean;
  portionResolved: boolean;
  portionReviewRequired: boolean;
} {
  const candidateChanged = item.selectedCandidateId !== nextCandidateId;
  const prevUnitLower = item.unitInput.trim().toLowerCase();
  const nextUnitLower = nextUnit.trim().toLowerCase();
  const unitChanged =
    isSentinelUnit(prevUnitLower) || prevUnitLower !== nextUnitLower;
  const needsPortionReview =
    unitChanged ||
    proposalNeedsPortionReview(item) ||
    Boolean(item.portionReviewRequired);
  const canAutoAcceptUnflagged =
    !unitChanged &&
    !proposalNeedsPortionReview(item) &&
    !item.portionReviewRequired &&
    item.portionStatus === "estimated";

  // H3: Never blindly carry over prior portion acceptance when food changes or unit resets
  const portionResolved =
    nextQuantity.trim() !== "" &&
    (candidateChanged
      ? canAutoAcceptUnflagged
      : item.portionResolved || canAutoAcceptUnflagged);

  return {
    requiresReview: unitChanged || item.requiresReview || needsPortionReview,
    portionResolved,
    portionReviewRequired: needsPortionReview,
  };
}

export function evaluateEditableItem(item: EditableMealReviewItem): {
  selectedCandidate: MealImageFoodCandidate | null;
  parsedQuantity: number;
  preview: DeterministicMacroPreview | null;
  validationError: string | null;
  needsExplicitPortionConfirm: boolean;
} {
  const selectedCandidate = item.selectedCandidateId
    ? item.candidates.find((c) => c.food._id === item.selectedCandidateId) ?? null
    : null;

  if (!selectedCandidate) {
    return {
      selectedCandidate: null,
      parsedQuantity: 0,
      preview: null,
      validationError:
        item.candidates.length > 0
          ? "Select a matching food from the list."
          : "Search and select a matching food before logging.",
      needsExplicitPortionConfirm: false,
    };
  }

  const trimmedQty = item.quantityInput.trim();
  if (!trimmedQty) {
    return {
      selectedCandidate,
      parsedQuantity: 0,
      preview: null,
      validationError:
        item.portionStatus === "unavailable"
          ? "Enter a portion quantity (automatic estimate unavailable)."
          : "Enter a portion quantity.",
      needsExplicitPortionConfirm: false,
    };
  }

  const parsedQuantity = Number(trimmedQty);
  const { preview, error } = computeCandidateMacroPreview(
    selectedCandidate.food,
    parsedQuantity,
    item.unitInput
  );

  if (error) {
    return {
      selectedCandidate,
      parsedQuantity,
      preview,
      validationError: error,
      needsExplicitPortionConfirm: false,
    };
  }

  if (item.persisted) {
    return {
      selectedCandidate,
      parsedQuantity,
      preview,
      validationError: null,
      needsExplicitPortionConfirm: false,
    };
  }

  if (!item.matchResolved) {
    return {
      selectedCandidate,
      parsedQuantity,
      preview,
      validationError: "Confirm a database match before logging.",
      needsExplicitPortionConfirm: false,
    };
  }

  if (item.requiresReview && !item.portionResolved) {
    return {
      selectedCandidate,
      parsedQuantity,
      preview,
      validationError: item.isMixedDish
        ? "Mixed dish requires review: adjust portion or confirm the estimated portion."
        : "Uncertain portion requires review: adjust quantity/unit or confirm the estimate.",
      needsExplicitPortionConfirm: true,
    };
  }

  return {
    selectedCandidate,
    parsedQuantity,
    preview,
    validationError: null,
    needsExplicitPortionConfirm: false,
  };
}

export const MealImageLogger: React.FC<MealImageLoggerProps> = ({ date }) => {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadResetKey, setUploadResetKey] = useState(0);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [analysisResult, setAnalysisResult] =
    useState<MealImageAnalysisResponse | null>(null);
  const [reviewItems, setReviewItems] = useState<EditableMealReviewItem[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const isAnalyzingRef = useRef(false);
  const isSavingRef = useRef(false);
  const abortControllerRef = useRef<AbortController | null>(null);

  const queryClient = useQueryClient();

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const handleFileSelected = (file: File) => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    isAnalyzingRef.current = false;
    setIsAnalyzing(false);
    setSelectedFile(file);
    setAnalysisError(null);
    setAnalysisResult(null);
    setReviewItems([]);
    setSaveError(null);
  };

  const handleRemoveImage = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    isAnalyzingRef.current = false;
    setIsAnalyzing(false);
    setSelectedFile(null);
    setAnalysisError(null);
    setAnalysisResult(null);
    setReviewItems([]);
    setSaveError(null);
  };

  const handleUploadComponentError = (err: Error) => {
    setAnalysisError(err.message);
  };

  const handleAnalyze = async () => {
    if (!selectedFile || isAnalyzingRef.current || isSavingRef.current) {
      return;
    }

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    isAnalyzingRef.current = true;

    setIsAnalyzing(true);
    setAnalysisError(null);
    setAnalysisResult(null);
    setReviewItems([]);
    setSaveError(null);

    try {
      const preparedBlob = await compressAndStripClientImage(selectedFile);
      if (controller.signal.aborted || abortControllerRef.current !== controller) {
        return;
      }

      const result = await analyzeMealImage(preparedBlob, {
        signal: controller.signal,
      });

      if (controller.signal.aborted || abortControllerRef.current !== controller) {
        return;
      }

      setAnalysisResult(result);
      setReviewItems((result.proposals || []).map(mapProposalToEditableItem));
    } catch (err: unknown) {
      if (
        controller.signal.aborted ||
        axios.isCancel(err) ||
        abortControllerRef.current !== controller
      ) {
        return;
      }
      setAnalysisError(getErrorMessage(err));
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
        isAnalyzingRef.current = false;
        setIsAnalyzing(false);
      }
    }
  };

  const handleCancelAnalysis = () => {
    const active = abortControllerRef.current;
    abortControllerRef.current = null;
    active?.abort();
    isAnalyzingRef.current = false;
    setIsAnalyzing(false);
  };

  const handleCandidateChange = (index: number, candidateId: string) => {
    setReviewItems((prev) =>
      prev.map((item, idx) => {
        if (idx !== index) return item;
        const nextCandidate = item.candidates.find(
          (c) => c.food._id === candidateId
        );

        if (!candidateId || !nextCandidate) {
          return {
            ...item,
            selectedCandidateId: null,
            matchResolved: false,
            portionResolved: false,
            requiresReview: true,
          };
        }

        // M4: Validate against the NEW candidate's supported units (without keeping incompatible old units)
        const supportedUnits = getSupportedUnitsForCandidate(nextCandidate.food);
        const currentLower = item.unitInput.trim().toLowerCase();
        const effectiveUnitLower = nextCandidate.effectiveUnit
          ?.trim()
          .toLowerCase();
        const nextUnit =
          !isSentinelUnit(currentLower) && supportedUnits.includes(currentLower)
            ? currentLower
            : (effectiveUnitLower && supportedUnits.includes(effectiveUnitLower)
                ? effectiveUnitLower
                : undefined) ||
              nextCandidate.food.servings[0]?.unit?.trim().toLowerCase() ||
              nextCandidate.food.baseUnit;

        // H3: Never populate 100g / baseQuantity automatically when portion was unavailable
        const nextQuantity =
          item.quantityInput.trim() !== ""
            ? item.quantityInput
            : item.portionStatus !== "unavailable" && nextCandidate.effectiveQuantity !== null
            ? String(nextCandidate.effectiveQuantity)
            : "";

        const nextSelectionState = resolveCandidateSelectionState(
          item,
          nextCandidate.food._id,
          nextUnit,
          nextQuantity
        );

        return {
          ...item,
          selectedCandidateId: nextCandidate.food._id,
          unitInput: nextUnit,
          quantityInput: nextQuantity,
          matchResolved: true,
          portionResolved: nextSelectionState.portionResolved,
          portionReviewRequired: nextSelectionState.portionReviewRequired,
          requiresReview: nextSelectionState.requiresReview,
          status: "matched",
        };
      })
    );
  };

  const handleQuantityChange = (index: number, value: string) => {
    setReviewItems((prev) =>
      prev.map((item, idx) =>
        idx === index
          ? {
              ...item,
              quantityInput: value,
              portionResolved: value.trim().length > 0,
            }
          : item
      )
    );
  };

  const handleUnitChange = (index: number, value: string) => {
    setReviewItems((prev) =>
      prev.map((item, idx) =>
        idx === index
          ? {
              ...item,
              unitInput: value,
              portionResolved:
                item.quantityInput.trim().length > 0 ? true : item.portionResolved,
            }
          : item
      )
    );
  };

  const handleConfirmEstimatedPortion = (index: number) => {
    setReviewItems((prev) =>
      prev.map((item, idx) =>
        idx === index && item.quantityInput.trim().length > 0
          ? { ...item, portionResolved: true }
          : item
      )
    );
  };

  const handleRemoveItem = (index: number) => {
    setReviewItems((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleToggleSearch = (index: number) => {
    setReviewItems((prev) =>
      prev.map((item, idx) =>
        idx === index
          ? {
              ...item,
              showSearch: !item.showSearch,
              searchQuery: item.searchQuery || item.extractedFood,
              searchError: null,
            }
          : item
      )
    );
  };

  const handleSearchQueryChange = (index: number, value: string) => {
    setReviewItems((prev) =>
      prev.map((item, idx) =>
        idx === index ? { ...item, searchQuery: value, searchError: null } : item
      )
    );
  };

  const handleSearchDatabase = async (index: number) => {
    const target = reviewItems[index];
    if (!target) return;
    const query = (target.searchQuery || target.extractedFood).trim();
    if (!query) return;

    setReviewItems((prev) =>
      prev.map((item, idx) =>
        idx === index ? { ...item, isSearching: true, searchError: null } : item
      )
    );

    try {
      const results = await searchFoods(query);
      setReviewItems((prev) =>
        prev.map((item, idx) =>
          idx === index
            ? {
                ...item,
                isSearching: false,
                searchResults: results,
                searchError:
                  results.length === 0 ? "No matching foods found in database." : null,
              }
            : item
        )
      );
    } catch (err: unknown) {
      setReviewItems((prev) =>
        prev.map((item, idx) =>
          idx === index
            ? { ...item, isSearching: false, searchError: getErrorMessage(err) }
            : item
        )
      );
    }
  };

  const handleSelectSearchedFood = (index: number, food: NutritionFood) => {
    setReviewItems((prev) =>
      prev.map((item, idx) => {
        if (idx !== index) return item;
        const trimmedQty = item.quantityInput.trim();
        const parsedQty = Number(trimmedQty);
        const hasValidExistingQty =
          trimmedQty !== "" && Number.isFinite(parsedQty) && parsedQty > 0;

        // H3: Keep empty when portion is unavailable until user specifies quantity
        const nextQuantityStr = hasValidExistingQty
          ? trimmedQty
          : item.portionStatus === "unavailable"
          ? ""
          : String(food.servings?.[0]?.quantity || food.baseQuantity);

        const preferredUnit = isSentinelUnit(item.unitInput)
          ? food.servings?.[0]?.unit || food.baseUnit
          : item.unitInput;
        const candidate = foodToCandidate(
          food,
          hasValidExistingQty ? parsedQty : food.baseQuantity,
          preferredUnit
        );
        const existingIdx = item.candidates.findIndex(
          (c) => c.food._id === candidate.food._id
        );
        const nextCandidates =
          existingIdx >= 0
            ? item.candidates.map((c, ci) => (ci === existingIdx ? candidate : c))
            : [candidate, ...item.candidates];

        // M4: Validate current unit solely against newly chosen DB food
        const supportedUnits = getSupportedUnitsForCandidate(candidate.food);
        const preferredLower = preferredUnit.trim().toLowerCase();
        const resolvedUnit = supportedUnits.includes(preferredLower)
          ? preferredLower
          : candidate.food.servings[0]?.unit?.trim().toLowerCase() ||
            candidate.food.baseUnit;

        const nextSelectionState = resolveCandidateSelectionState(
          item,
          candidate.food._id,
          resolvedUnit,
          nextQuantityStr
        );

        return {
          ...item,
          candidates: nextCandidates,
          selectedCandidateId: candidate.food._id,
          quantityInput: nextQuantityStr,
          unitInput: resolvedUnit,
          matchResolved: true,
          portionResolved: nextSelectionState.portionResolved,
          portionReviewRequired: nextSelectionState.portionReviewRequired,
          requiresReview: nextSelectionState.requiresReview,
          status: "matched",
          showSearch: false,
          searchResults: [],
        };
      })
    );
  };

  const evaluatedItems = reviewItems.map((item) => ({
    item,
    evalResult: evaluateEditableItem(item),
  }));

  const hasInvalidItems = evaluatedItems.some(
    ({ item, evalResult }) => !item.persisted && evalResult.validationError !== null
  );
  const pendingToPersist = evaluatedItems.filter(({ item }) => !item.persisted);
  const persistedItemsCount = evaluatedItems.length - pendingToPersist.length;
  const canConfirm =
    pendingToPersist.length > 0 && !hasInvalidItems && !isSaving && !isAnalyzing;

  const readyItemsCount = evaluatedItems.filter(
    ({ evalResult }) => evalResult.validationError === null && evalResult.preview !== null
  ).length;
  const unconfirmedEstimateItems = evaluatedItems.filter(
    ({ evalResult }) => evalResult.validationError !== null && evalResult.preview !== null
  );
  const excludedCount = evaluatedItems.length - readyItemsCount;
  const isPartialTotal = excludedCount > 0;
  const hasApproxPortions = reviewItems.some(
    (item) => item.requiresReview || item.portionStatus !== "estimated" || item.isMixedDish
  );

  const totalPreview = evaluatedItems.reduce(
    (acc, { evalResult }) => {
      if (evalResult.validationError === null && evalResult.preview) {
        acc.calories += evalResult.preview.calories;
        acc.protein += evalResult.preview.protein;
        acc.carbs += evalResult.preview.carbs;
        acc.fat += evalResult.preview.fat;
      }
      return acc;
    },
    { calories: 0, protein: 0, carbs: 0, fat: 0 }
  );

  const unconfirmedPreviewCalories = unconfirmedEstimateItems.reduce(
    (sum, { evalResult }) => sum + (evalResult.preview?.calories ?? 0),
    0
  );

  const handleConfirmAndLog = async () => {
    if (!canConfirm || isSavingRef.current) {
      return;
    }

    const itemsToSave = evaluatedItems.filter(({ item }) => !item.persisted);
    if (itemsToSave.length === 0) {
      return;
    }

    // Pre-validate all remaining items before executing any writes
    for (const { evalResult } of itemsToSave) {
      if (!evalResult.selectedCandidate || evalResult.validationError) {
        const msg =
          evalResult.validationError ||
          "Please review and complete all meal items before saving.";
        setSaveError(msg);
        return;
      }
    }

    isSavingRef.current = true;
    setIsSaving(true);
    setSaveError(null);

    const newlyPersistedIds = new Set<string>();
    try {
      for (const { item, evalResult } of itemsToSave) {
        await createNutritionEntry({
          date,
          foodName: evalResult.selectedCandidate!.food.name,
          quantity: evalResult.parsedQuantity,
          unit: item.unitInput.trim(),
        });
        newlyPersistedIds.add(item.id);
      }

      const totalLogged = persistedItemsCount + newlyPersistedIds.size;
      toast.success(
        `Logged ${totalLogged} ${
          totalLogged === 1 ? "food item" : "food items"
        } from meal photo!`
      );

      setSelectedFile(null);
      setAnalysisResult(null);
      setReviewItems([]);
      setAnalysisError(null);
      setUploadResetKey((k) => k + 1);
    } catch (err: unknown) {
      const msg = getErrorMessage(err);
      if (newlyPersistedIds.size > 0 || persistedItemsCount > 0) {
        const savedSoFar = persistedItemsCount + newlyPersistedIds.size;
        const remaining = itemsToSave.length - newlyPersistedIds.size;
        const partialMsg = `${savedSoFar} ${
          savedSoFar === 1 ? "item was" : "items were"
        } saved, but ${remaining} remaining ${
          remaining === 1 ? "item" : "items"
        } failed (${msg}). Retrying will only save remaining items.`;
        setSaveError(partialMsg);
        toast.error(partialMsg);
      } else {
        setSaveError(msg);
        toast.error(msg);
      }
    } finally {
      if (newlyPersistedIds.size > 0) {
        queryClient.invalidateQueries({ queryKey: ["nutrition"] });
        queryClient.invalidateQueries({ queryKey: ["daily-summary"] });
        if (newlyPersistedIds.size < itemsToSave.length) {
          setReviewItems((prev) =>
            prev.map((it) =>
              newlyPersistedIds.has(it.id) ? { ...it, persisted: true } : it
            )
          );
        }
      }
      isSavingRef.current = false;
      setIsSaving(false);
    }
  };

  const showEmptyOrUnsuitable =
    analysisResult !== null &&
    (analysisResult.status === "no_food" ||
      analysisResult.status === "unsuitable" ||
      reviewItems.length === 0);

  return (
    <section
      aria-label="Meal photo scanner"
      className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-2xl p-5 sm:p-6 shadow-sm"
    >
      <div className="flex items-center justify-between gap-2 mb-3">
        <h2 className="text-base font-bold text-[#111827] flex items-center gap-2 uppercase tracking-wide">
          <Camera className="text-cyan-600" size={18} />
          Scan Meal Photo
        </h2>
        {analysisResult && (
          <span className="text-[11px] font-semibold uppercase tracking-wide text-[#6B7280]">
            Review required
          </span>
        )}
      </div>

      <ImageUpload
        key={uploadResetKey}
        autoUpload={false}
        capture="environment"
        onFileSelected={handleFileSelected}
        onRemove={handleRemoveImage}
        onError={handleUploadComponentError}
        disabled={isAnalyzing || isSaving}
        helperText="Take or upload a meal photo. Image-based portions are approximate and reviewed before saving."
      />

      {/* Analyze Action (before results or after cancellation) */}
      {selectedFile && !isAnalyzing && !analysisResult && !analysisError && (
        <div className="mt-4 flex flex-col sm:flex-row gap-2">
          <button
            type="button"
            onClick={() => void handleAnalyze()}
            disabled={isAnalyzing || isSaving}
            className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-xl bg-[#111827] hover:bg-[#374151] px-4 py-2.5 text-sm font-bold text-white transition disabled:opacity-50"
            data-testid="analyze-meal-image-button"
          >
            <Sparkles size={16} />
            <span>Analyze Meal Photo</span>
          </button>
        </div>
      )}

      {/* Loading & Cancellation State */}
      {isAnalyzing && (
        <div
          className="mt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-cyan-200 bg-cyan-50/70 p-3.5"
          aria-live="polite"
          aria-busy="true"
          data-testid="meal-image-loading"
        >
          <div className="flex items-center gap-3 text-sm font-semibold text-cyan-900">
            <div className="h-5 w-5 shrink-0 animate-spin rounded-full border-2 border-cyan-600 border-t-transparent" />
            <span>Recognizing foods and estimating portions...</span>
          </div>
          <button
            type="button"
            onClick={handleCancelAnalysis}
            className="min-h-[44px] px-4 py-2 rounded-lg border border-cyan-300 bg-white text-xs font-bold text-cyan-900 hover:bg-cyan-100 transition shrink-0"
            data-testid="cancel-meal-analysis-button"
          >
            Cancel
          </button>
        </div>
      )}

      {/* Analysis Error State with Retry */}
      {analysisError && !isAnalyzing && (
        <div
          className="mt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-700"
          role="alert"
          data-testid="meal-image-error"
        >
          <div className="flex items-start gap-2">
            <AlertCircle size={16} className="shrink-0 mt-0.5 text-red-600" />
            <span className="font-medium">{analysisError}</span>
          </div>
          {selectedFile && (
            <button
              type="button"
              onClick={() => void handleAnalyze()}
              className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-red-300 bg-white px-3.5 py-2 text-xs font-bold text-red-800 hover:bg-red-100 transition shrink-0"
              data-testid="retry-meal-analysis-button"
            >
              <RefreshCw size={14} />
              <span>Retry</span>
            </button>
          )}
        </div>
      )}

      {/* No Food / Unsuitable Image State */}
      {showEmptyOrUnsuitable && analysisResult && !isAnalyzing && (
        <div
          className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"
          role="status"
          data-testid="meal-image-empty-state"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle size={18} className="shrink-0 mt-0.5 text-amber-600" />
            <div className="space-y-1.5 flex-1">
              <p className="font-bold">
                {analysisResult.status === "unsuitable"
                  ? "Image unsuitable for reliable food recognition"
                  : "No recognizable food detected"}
              </p>
              {analysisResult.imageAssessment.notes && (
                <p className="text-xs text-amber-800">
                  {analysisResult.imageAssessment.notes}
                </p>
              )}
              {analysisResult.imageAssessment.uncertaintyReasons.length > 0 && (
                <ul className="list-disc pl-4 text-xs text-amber-800 space-y-0.5">
                  {analysisResult.imageAssessment.uncertaintyReasons.map((reason, i) => (
                    <li key={i}>{reason}</li>
                  ))}
                </ul>
              )}
              <div className="pt-2 flex flex-wrap gap-2">
                {selectedFile && (
                  <button
                    type="button"
                    onClick={() => void handleAnalyze()}
                    className="min-h-[44px] inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3.5 py-2 text-xs font-bold text-amber-900 hover:bg-amber-100 transition"
                    data-testid="retry-meal-analysis-button"
                  >
                    <RefreshCw size={14} />
                    <span>Retry Analysis</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Review & Edit Recognized Items */}
      {analysisResult && reviewItems.length > 0 && !isAnalyzing && (
        <div className="mt-4 space-y-4" data-testid="meal-image-review">
          {/* Disclaimer & Image Ambiguity Notice */}
          <div className="rounded-xl border border-[#E5E7EB] bg-[#F7F8FA] p-3 text-xs text-[#4B5563] flex items-start gap-2">
            <Info size={15} className="shrink-0 mt-0.5 text-cyan-600" />
            <span>{analysisResult.disclaimer}</span>
          </div>

          {(analysisResult.imageAssessment.isAmbiguous ||
            analysisResult.imageAssessment.isObscured) && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 flex items-start gap-2">
              <AlertTriangle size={15} className="shrink-0 mt-0.5 text-amber-600" />
              <div>
                <p className="font-bold">Image ambiguity detected</p>
                {analysisResult.imageAssessment.uncertaintyReasons.length > 0 && (
                  <p className="mt-0.5">
                    {analysisResult.imageAssessment.uncertaintyReasons.join(" • ")}
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Individual Recognized Items */}
          <div className="space-y-3">
            {evaluatedItems.map(({ item, evalResult }, index) => {
              const rawFallbackUnits = ["g", "ml", "kg", "l", "piece", "serving", "cup", "tbsp"];
              const supportedUnits = evalResult.selectedCandidate
                ? getSupportedUnitsForCandidate(evalResult.selectedCandidate.food)
                : isSentinelUnit(item.unitInput)
                ? rawFallbackUnits
                : Array.from(new Set([item.unitInput.trim().toLowerCase(), ...rawFallbackUnits]));

              return (
                <div
                  key={item.id}
                  className={`rounded-xl border p-4 space-y-3 ${
                    evalResult.validationError
                      ? "border-amber-300 bg-amber-50/40"
                      : "border-[#E5E7EB] bg-[#F7F8FA]"
                  }`}
                  data-testid={`meal-review-item-${index}`}
                >
                  {/* Header */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h3 className="text-sm font-bold text-[#111827] capitalize">
                          {item.extractedFood}
                        </h3>
                        {item.persisted && (
                          <span
                            className="rounded-full bg-emerald-100 border border-emerald-300 px-2 py-0.5 text-[11px] font-bold text-emerald-800"
                            data-testid={`persisted-badge-${index}`}
                          >
                            Saved to log
                          </span>
                        )}
                        {item.isMixedDish && (
                          <span className="rounded-full bg-purple-50 border border-purple-200 px-2 py-0.5 text-[11px] font-semibold text-purple-700">
                            Mixed dish
                          </span>
                        )}
                        <span className="rounded-full bg-white border border-[#E5E7EB] px-2 py-0.5 text-[11px] font-medium text-[#4B5563]">
                          {item.preparationMethod}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-[#6B7280]">
                        {item.description}
                      </p>
                      {item.visibleIngredients.length > 0 && (
                        <p className="mt-1 text-[11px] text-[#6B7280]">
                          Visible: {item.visibleIngredients.join(", ")}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveItem(index)}
                      disabled={isSaving || Boolean(item.persisted)}
                      aria-label={`Remove ${item.extractedFood}`}
                      className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-[#6B7280] hover:bg-[#E5E7EB] hover:text-red-600 transition shrink-0 disabled:opacity-50"
                      data-testid={`remove-meal-item-${index}`}
                    >
                      <X size={18} />
                    </button>
                  </div>

                  {/* Confidence & Uncertainty Indicators */}
                  <div className="flex flex-wrap gap-1.5 text-[11px] font-semibold">
                    <span
                      className={`rounded-full border px-2 py-0.5 ${getConfidenceBadgeClasses(
                        item.recognitionConfidence
                      )}`}
                    >
                      Food: {item.recognitionConfidence}
                    </span>
                    <span
                      className={`rounded-full border px-2 py-0.5 ${getConfidenceBadgeClasses(
                        item.portionConfidence
                      )}`}
                    >
                      Portion: {item.portionConfidence}
                    </span>
                  </div>

                  {item.uncertaintyIndicators.length > 0 && (
                    <p className="text-xs text-amber-700 font-medium">
                      Uncertain: {item.uncertaintyIndicators.join(" • ")}
                    </p>
                  )}

                  {/* Food Database Match Selector */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor={`food-match-${index}`}
                        className="text-xs font-bold text-[#111827]"
                      >
                        Database Match
                      </label>
                      <button
                        type="button"
                        onClick={() => handleToggleSearch(index)}
                        disabled={isSaving || Boolean(item.persisted)}
                        className="min-h-[44px] px-2 inline-flex items-center gap-1 text-xs font-semibold text-cyan-700 hover:text-cyan-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-cyan-500 disabled:opacity-50"
                        data-testid={`toggle-food-search-${index}`}
                      >
                        <Search size={13} />
                        <span>{item.showSearch ? "Hide search" : "Search other food"}</span>
                      </button>
                    </div>

                    {item.candidates.length > 0 && (
                      <select
                        id={`food-match-${index}`}
                        disabled={isSaving || Boolean(item.persisted)}
                        value={item.selectedCandidateId || ""}
                        onChange={(e) => handleCandidateChange(index, e.target.value)}
                        aria-label={`Food match for ${item.extractedFood}`}
                        className="w-full min-h-[44px] rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm font-medium text-[#111827] focus:border-cyan-500 focus:outline-none"
                        data-testid={`candidate-select-${index}`}
                      >
                        {item.selectedCandidateId === null && (
                          <option value="">
                            -- Select matching food ({item.candidates.length} plausible) --
                          </option>
                        )}
                        {item.candidates.map((c) => (
                          <option key={c.food._id} value={c.food._id}>
                            {c.food.name}
                          </option>
                        ))}
                      </select>
                    )}

                    {/* Inline Food Database Search */}
                    {item.showSearch && (
                      <div className="rounded-lg border border-[#E5E7EB] bg-white p-2.5 space-y-2">
                        <div className="flex flex-col sm:flex-row gap-2">
                          <input
                            type="text"
                            disabled={isSaving || Boolean(item.persisted)}
                            value={item.searchQuery}
                            onChange={(e) =>
                              handleSearchQueryChange(index, e.target.value)
                            }
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                if (!item.isSearching && !isSaving && !item.persisted) {
                                  void handleSearchDatabase(index);
                                }
                              }
                            }}
                            placeholder="Search food database..."
                            aria-label={`Search food database for ${item.extractedFood}`}
                            className="flex-1 min-h-[44px] rounded-lg border border-[#E5E7EB] bg-[#F7F8FA] px-3 py-2 text-sm text-[#111827] focus:border-cyan-500 focus:bg-white focus:outline-none disabled:opacity-50"
                            data-testid={`food-search-input-${index}`}
                          />
                          <button
                            type="button"
                            onClick={() => void handleSearchDatabase(index)}
                            disabled={item.isSearching || isSaving || Boolean(item.persisted)}
                            className="min-h-[44px] rounded-lg bg-[#111827] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#374151] focus:outline-none focus:ring-2 focus:ring-cyan-500 transition disabled:opacity-50"
                            data-testid={`food-search-button-${index}`}
                          >
                            {item.isSearching ? "Searching..." : "Search"}
                          </button>
                        </div>
                        {item.searchError && (
                          <p className="text-xs text-amber-700 font-medium">
                            {item.searchError}
                          </p>
                        )}
                        {item.searchResults.length > 0 && (
                          <ul className="max-h-40 overflow-y-auto divide-y divide-[#E5E7EB] border border-[#E5E7EB] rounded-lg">
                            {item.searchResults.map((food, fIdx) => (
                              <li key={food._id || `${food.name}-${fIdx}`}>
                                <button
                                  type="button"
                                  onClick={() => handleSelectSearchedFood(index, food)}
                                  className="w-full min-h-[44px] px-3 py-2 text-left hover:bg-[#F7F8FA] transition"
                                >
                                  <div className="text-xs font-bold text-[#111827]">
                                    {food.name}
                                  </div>
                                  <div className="text-[11px] text-[#6B7280]">
                                    {Math.round(food.calories)} kcal / {food.baseQuantity}
                                    {food.baseUnit}
                                  </div>
                                </button>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Portion Quantity & Unit Controls */}
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label
                        htmlFor={`portion-qty-${index}`}
                        className="block text-xs font-bold text-[#111827] mb-1"
                      >
                        Quantity
                      </label>
                      <input
                        id={`portion-qty-${index}`}
                        type="number"
                        min="0.1"
                        max="10000"
                        step="any"
                        disabled={isSaving || Boolean(item.persisted)}
                        value={item.quantityInput}
                        onChange={(e) =>
                          handleQuantityChange(index, e.target.value)
                        }
                        aria-label={`Quantity for ${item.extractedFood}`}
                        className="w-full min-h-[44px] rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm font-medium text-[#111827] focus:border-cyan-500 focus:outline-none"
                        data-testid={`portion-quantity-input-${index}`}
                      />
                    </div>
                    <div>
                      <label
                        htmlFor={`portion-unit-${index}`}
                        className="block text-xs font-bold text-[#111827] mb-1"
                      >
                        Unit
                      </label>
                      <select
                        id={`portion-unit-${index}`}
                        disabled={isSaving || Boolean(item.persisted)}
                        value={item.unitInput}
                        onChange={(e) => handleUnitChange(index, e.target.value)}
                        aria-label={`Unit for ${item.extractedFood}`}
                        className="w-full min-h-[44px] rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm font-medium text-[#111827] focus:border-cyan-500 focus:outline-none"
                        data-testid={`portion-unit-select-${index}`}
                      >
                        {supportedUnits.map((u) => (
                          <option key={u} value={u}>
                            {u}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Item Validation or Calculated Macro Preview */}
                  {evalResult.preview && (
                    <div
                      className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${
                        evalResult.validationError
                          ? "border-amber-200 bg-amber-50/60"
                          : "border-[#E5E7EB] bg-white"
                      }`}
                      data-testid={`item-macro-preview-${index}`}
                    >
                      <span className="font-bold text-[#111827]">
                        {evalResult.preview.calories} kcal
                        {evalResult.validationError ? " (est. — needs review)" : ""}
                      </span>
                      <div className="flex gap-3 font-semibold text-[#6B7280]">
                        <span>
                          <span className="text-cyan-600 font-bold">P</span>{" "}
                          {evalResult.preview.protein}g
                        </span>
                        <span>
                          <span className="text-blue-600 font-bold">C</span>{" "}
                          {evalResult.preview.carbs}g
                        </span>
                        <span>
                          <span className="text-orange-500 font-bold">F</span>{" "}
                          {evalResult.preview.fat}g
                        </span>
                      </div>
                    </div>
                  )}

                  {evalResult.validationError && (
                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-amber-800 flex items-center gap-1.5">
                        <AlertCircle size={14} className="shrink-0" />
                        <span>{evalResult.validationError}</span>
                      </p>
                      {evalResult.needsExplicitPortionConfirm && evalResult.preview && (
                        <button
                          type="button"
                          onClick={() => handleConfirmEstimatedPortion(index)}
                          disabled={isSaving}
                          className="min-h-[44px] inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs font-bold text-amber-900 hover:bg-amber-100 transition disabled:opacity-50"
                          data-testid={`confirm-approx-portion-${index}`}
                        >
                          <Check size={14} />
                          <span>
                            Accept Estimated Portion ({item.quantityInput} {item.unitInput})
                          </span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Meal Totals Summary */}
          <div
            className={`rounded-xl border p-3.5 ${
              isPartialTotal
                ? "border-amber-300 bg-amber-50/50"
                : "border-[#E5E7EB] bg-[#F7F8FA]"
            }`}
            data-testid="meal-totals-summary"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wide text-[#4B5563]">
                {isPartialTotal
                  ? `Partial Meal Total (${readyItemsCount} of ${evaluatedItems.length} items included — ${excludedCount} pending review)`
                  : hasApproxPortions
                  ? `Estimated Meal Total (${readyItemsCount} ${readyItemsCount === 1 ? "item" : "items"} reviewed)`
                  : "Calculated Meal Total"}
              </span>
              <span className="text-base font-bold text-[#111827]">
                {totalPreview.calories} kcal
              </span>
            </div>
            <div className="mt-1.5 flex gap-4 text-xs font-bold">
              <span className="text-cyan-700">P {totalPreview.protein}g</span>
              <span className="text-blue-700">C {totalPreview.carbs}g</span>
              <span className="text-orange-600">F {totalPreview.fat}g</span>
            </div>
            {isPartialTotal && (
              <p className="mt-2 text-[11px] font-medium text-amber-800">
                {excludedCount} {excludedCount === 1 ? "item is" : "items are"} excluded from this total until reviewed
                {unconfirmedPreviewCalories > 0
                  ? ` (${unconfirmedPreviewCalories} kcal in unconfirmed estimates).`
                  : "."}
              </p>
            )}
          </div>

          {saveError && (
            <div
              className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-700 flex items-center gap-2"
              role="alert"
              data-testid="meal-save-error"
            >
              <AlertCircle size={15} className="shrink-0" />
              <span>{saveError}</span>
            </div>
          )}

          {/* Confirm & Log / Re-analyze Actions */}
          <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => void handleAnalyze()}
              disabled={!selectedFile || isAnalyzing || isSaving || persistedItemsCount > 0}
              className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#E5E7EB] bg-white hover:bg-[#F7F8FA] px-4 py-2.5 text-sm font-bold text-[#111827] transition disabled:opacity-50"
              data-testid="reanalyze-meal-image-button"
            >
              <RefreshCw size={15} />
              <span>Re-analyze</span>
            </button>
            <button
              type="button"
              onClick={() => void handleConfirmAndLog()}
              disabled={!canConfirm}
              className="flex-1 min-h-[44px] flex items-center justify-center gap-2 rounded-xl bg-cyan-600 hover:bg-cyan-700 px-5 py-2.5 text-sm font-bold text-white transition disabled:opacity-50"
              data-testid="confirm-meal-image-button"
            >
              {isSaving ? (
                <div className="h-5 w-5 animate-spin rounded-full border-2 border-white/25 border-t-white" />
              ) : (
                <Check size={18} />
              )}
              <span>
                {persistedItemsCount > 0
                  ? `Retry Remaining ${pendingToPersist.length} ${
                      pendingToPersist.length === 1 ? "Item" : "Items"
                    }`
                  : `Confirm & Log ${
                      reviewItems.length === 1
                        ? "1 Item"
                        : `${reviewItems.length} Items`
                    }`}
              </span>
            </button>
          </div>
        </div>
      )}
    </section>
  );
};

export default MealImageLogger;
