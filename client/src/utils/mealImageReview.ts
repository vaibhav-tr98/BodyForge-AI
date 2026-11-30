import {
  computeCandidateMacroPreview,
  getSupportedUnitsForCandidate,
  isSentinelUnit,
} from "./nutritionPreview";
import type {
  DeterministicMacroPreview,
  MealImageFoodCandidate,
  MealImageProposalItem,
  NutritionFood,
} from "../types";

/**
 * Editable client review item derived from a recognized meal image proposal.
 */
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

/**
 * Determines whether a recognized meal proposal requires explicit user portion review.
 */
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

/**
 * Maps an API meal image proposal into an editable UI review item without guessing missing portions.
 */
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

/**
 * Resolves review and portion-confirmation flags when switching candidate foods or units.
 */
export function resolveCandidateSelectionState(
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

/**
 * Evaluates a review item's selected database match, portion validity, and deterministic macro preview.
 */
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
