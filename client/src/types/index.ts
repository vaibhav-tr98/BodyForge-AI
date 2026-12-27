// ── User ────────────────────────────────────────────────────────────────────────

export interface User {
  id: string;
  name: string;
  email: string;
  height?: number;
  weight?: number;
  goal?: string;
  experience?: string;
  age?: number;
  gender?: string;
  activityLevel?: string;
  fitnessGoal?: string;
  timezone?: string;
  createdAt: string;
  updatedAt: string;
}

// ── API Responses ───────────────────────────────────────────────────────────────

export interface ApiResponse<T> {
  success: boolean;
  message?: string;
  data?: T;
}

export interface AuthResponse {
  user: User;
  token: string;
}

// ── Profile ─────────────────────────────────────────────────────────────────────

export interface ProfileUpdateData {
  name?: string;
  height?: number;
  weight?: number;
  goal?: string;
  experience?: string;
  age?: number;
  gender?: string;
  activityLevel?: string;
  fitnessGoal?: string;
  timezone?: string;
}

// ── Workouts ────────────────────────────────────────────────────────────────────

export interface Exercise {
  name: string;
  sets: number;
  reps: number;
  weight?: number;
}

export interface Workout {
  id: string;
  name: string;
  description?: string;
  exercises: Exercise[];
  createdAt: string;
  updatedAt: string;
}

export interface CreateWorkoutRequest {
  name: string;
  description?: string;
  exercises: Exercise[];
}

export type UpdateWorkoutRequest = Partial<CreateWorkoutRequest>;

// ── Workout Sessions ────────────────────────────────────────────────────────────

export interface PreviousSetSnapshot {
  setNumber: number;
  weight: number;
  reps: number;
  rir?: number;
}

export interface SessionSet {
  setNumber: number;
  weight: number;
  reps: number;
  completed: boolean;
  rir?: number;
}

export interface SessionExercise {
  exerciseName: string;
  plannedSets: number;
  plannedReps: number;
  plannedWeight?: number;
  executionOrder?: number;
  progressionInsight?: {
    reason: string;
    previousWeight?: number;
    previousReps?: number;
    previousTotalReps?: number;
    previousSets?: PreviousSetSnapshot[];
  };
  sets: SessionSet[];
}

export interface WorkoutSession {
  id: string;
  workout: string | { _id: string; name: string; description?: string };
  startedAt: string;
  completedAt?: string | null;
  status: "active" | "completed";
  exercises: SessionExercise[];
  createdAt: string;
  updatedAt: string;
}

export interface UpdateWorkoutSessionRequest {
  exercises: SessionExercise[];
  expectedUpdatedAt?: string;
}

// ── Progression ─────────────────────────────────────────────────────────────────

export interface ProgressionRecommendation {
  weight: number;
  sets: number;
  minReps: number;
  maxReps: number;
}

export interface LatestPerformance {
  weight: number;
  setsCompleted: number;
  totalReps: number;
  sets?: PreviousSetSnapshot[];
}

export type RecommendationConfidence = "low" | "medium" | "high";

export interface ProgressionResponse {
  exerciseName: string;
  recommendation: ProgressionRecommendation | null;
  reason: string;
  confidence: RecommendationConfidence;
  basedOnSessions: number;
  latestPerformance: LatestPerformance | null;
}

// ── Analytics ───────────────────────────────────────────────────────────────────

export interface AnalyticsSummary {
  totalWorkouts: number;
  workoutsThisWeek: number;
  currentStreak: number;
  totalVolume: number;
  totalExercises: number;
}

export interface RecentWorkout {
  id: string;
  workoutName: string | null;
  completedAt: string; // ISO date string from API
  exerciseCount: number;
  totalVolume: number;
}

export interface DashboardAnalytics {
  summary: AnalyticsSummary;
  recentWorkouts: RecentWorkout[];
  progressionRecommendation: ProgressionResponse | null;
}

export interface WorkoutActivityDay {
  date: string; // YYYY-MM-DD
  count: number;
}

export interface WorkoutActivityResponse {
  days: WorkoutActivityDay[];
  totalWorkoutDays: number;
  totalWorkouts: number;
}

export interface ExerciseProgressPoint {
  date: string; // ISO date string from API
  weight: number;
  totalReps: number;
  volume: number;
}

export interface ExerciseProgress {
  exerciseName: string;
  bestWeight: number;
  bestReps: number;
  totalVolume: number;
  sessions: ExerciseProgressPoint[];
}

export interface PersonalRecord {
  exerciseName: string;
  heaviestWeight: number;
  bestReps: number;
  bestSessionVolume: number;
  firstRecordedWeight: number | null;
  weightImprovementPercent: number | null;
  lastPerformedAt: string;
  totalSessions: number;
}

export interface TrainingInsight {
  type: "strongest" | "improvement" | "most_trained" | "newest_pr";
  title: string;
  exerciseName: string;
  value: string;
}

export interface PRAndInsightsResponse {
  personalRecords: PersonalRecord[];
  insights: TrainingInsight[];
}

export interface PRResult {
  type: "weight" | "reps" | "volume";
  exerciseName: string;
  value: number;
  previousValue: number;
}

export interface CompleteSessionResponse {
  session: WorkoutSession;
  newPersonalRecords?: PRResult[];
}

export type TrainingReadinessStatus = "ready" | "moderate" | "light" | "recent" | "no_history";

export interface MuscleReadiness {
  muscle: string;
  readinessScore: number;
  status: TrainingReadinessStatus;
  lastTrainedAt: string | null;
  daysSinceLastTrained: number | null;
  sessionsLast7Days: number;
  sessionsLast14Days: number;
}

export interface TrainingReadiness {
  overallScore: number;
  status: TrainingReadinessStatus;
  recommendation: {
    muscleGroups: string[];
    reason: string;
  };
  muscleGroups: MuscleReadiness[];
}

export interface TodayWorkoutRecommendation {
  workoutId: string;
  workoutName: string;
  reason: string;
  readinessScore: number;
  confidence: "high" | "medium" | "low";
}

export interface WorkoutRecommendationResponse {
  recommendation: TodayWorkoutRecommendation | null;
  reason?: string;
}

// -- Nutrition -------------------------------------------------------------------

export interface CreateNutritionEntryRequest {
  date: string;
  foodId?: string;
  foodName: string;
  quantity: number;
  unit: string;
  mealCategory?: "breakfast" | "lunch" | "dinner" | "snack" | "pre_workout" | "post_workout" | "other";
  clientRequestId?: string;
  catalogSnapshot?: {
    fingerprint: string;
    foodName: string;
    baseQuantity: number;
    baseUnit: string;
    calories: number;
    protein: number;
    carbs: number;
    fat: number;
    servings?: NutritionFoodServing[];
  };
}

export interface UpdateNutritionEntryRequest {
  date?: string;
  foodName?: string;
  quantity?: number;
  unit?: string;
}

export interface NutritionFoodServing {
  unit: string;
  quantity: number;
  equivalent: number;
}

export interface NutritionFood {
  _id?: string;
  name: string;
  aliases?: string[];
  category?: string;
  baseQuantity: number;
  baseUnit: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  servings?: NutritionFoodServing[];
}

export type FoodConfidenceLevel = "high" | "medium" | "low" | "uncertain" | "unavailable";
export type ImageSuitabilityStatus = "suitable" | "ambiguous" | "no_food" | "unsuitable";
export type PortionEstimationStatus = "estimated" | "uncertain" | "unavailable";

export interface DeterministicMacroPreview {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
}

export interface AnalyzeLogFoodCandidate {
  food: {
    _id: string;
    name: string;
  };
  preview: DeterministicMacroPreview;
}

export interface AnalyzeLogProposalItem {
  extractedFood: string;
  quantity: number;
  unit: string;
  candidates: AnalyzeLogFoodCandidate[];
  selectedCandidateId: string | null;
  requiresReview: boolean;
  status: "matched" | "ambiguous" | "not_found";
}

export interface AnalyzeLogResponse {
  proposals: AnalyzeLogProposalItem[];
}

export interface MealImageFoodCandidate {
  food: {
    _id: string;
    name: string;
    aliases?: string[];
    category?: string;
    baseQuantity: number;
    baseUnit: string;
    servings: NutritionFoodServing[];
    perBaseNutrition: DeterministicMacroPreview;
    fingerprint?: string;
  };
  matchScore: number;
  matchConfidence: "high" | "medium" | "low";
  effectiveQuantity: number | null;
  effectiveUnit: string | null;
  preview: DeterministicMacroPreview | null;
}

export interface MealImageProposalItem {
  id: string;
  extractedFood: string;
  description: string;
  preparationMethod: string;
  isMixedDish: boolean;
  visibleIngredients: string[];
  quantity: number | null;
  unit: string;
  estimatedGrams: number | null;
  portionConfidence: FoodConfidenceLevel;
  recognitionConfidence: FoodConfidenceLevel;
  uncertaintyIndicators: string[];
  portionStatus: PortionEstimationStatus;
  candidates: MealImageFoodCandidate[];
  selectedCandidateId: string | null;
  requiresReview: boolean;
  status: "matched" | "ambiguous" | "not_found";
}

export interface MealImageAnalysisResponse {
  status: "matched" | "needs_review" | "ambiguous" | "no_food" | "unsuitable";
  imageAssessment: {
    status: ImageSuitabilityStatus;
    isFoodImage: boolean;
    isAmbiguous: boolean;
    isObscured: boolean;
    overallConfidence: FoodConfidenceLevel;
    notes: string;
    uncertaintyReasons: string[];
  };
  proposals: MealImageProposalItem[];
  summary: {
    totalCalories: number;
    totalProtein: number;
    totalCarbs: number;
    totalFat: number;
    confirmedTotals?: DeterministicMacroPreview;
    estimatedTotals?: DeterministicMacroPreview;
    itemCount: number;
    matchedCount: number;
    confirmedCount?: number;
    estimatedCount?: number;
    unresolvedCount?: number;
    reviewRequiredCount: number;
    isPartial?: boolean;
  };
  disclaimer: string;
  metadata: {
    taskId: string;
    taskVersion: string;
    modelName: string;
    cached: boolean;
    latencyMs: number;
  };
}

export interface NutritionEntry {
  _id: string;
  user: string;
  date: string;
  foodId?: string;
  mealGroupId?: string;
  mealCategory?: "breakfast" | "lunch" | "dinner" | "snack" | "pre_workout" | "post_workout" | "other";
  foodName: string;
  quantity: number;
  unit: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  createdAt: string;
  updatedAt: string;
}



export type NutritionTrackingStatus = "complete" | "partial" | "unknown";

export interface NutritionSummary {
  date: string;
  totalCalories: number;
  totalProtein: number;
  totalCarbs: number;
  totalFat: number;
  entryCount: number;
  trackingStatus?: NutritionTrackingStatus;
  isDayComplete?: boolean;
  valuesAreEstimates?: boolean;
}

export interface NutritionHistoryDay {
  date: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  entryCount: number;
  trackingStatus?: NutritionTrackingStatus;
  isDayComplete?: boolean;
}

export interface NutritionHistoryResponse {
  days: NutritionHistoryDay[];
  averageCalories: number;
  averageProtein: number;
  averageCarbs: number;
  averageFat: number;
}

export interface NutritionOverview {
  date: string;
  nutrition: {
    calories: number;
    protein: number;
    carbs: number;
    fat: number;
  };
  entryCount?: number;
  trackingStatus?: NutritionTrackingStatus;
  isDayComplete?: boolean;
  valuesAreEstimates?: boolean;
  targetsAreEstimates?: boolean;
  targets: {
    calories: number;
    protein: number;
  } | null;
  progress: {
    caloriesPercent: number;
    proteinPercent: number;
  } | null;
  workout: {
    hasWorkout: boolean;
    workoutName?: string;
  };
  status: {
    calories: "below_target" | "on_track" | "target_reached" | "no_target";
    protein: "below_target" | "on_track" | "target_reached" | "no_target";
  };
}

// -- Progress --------------------------------------------------------------------

export interface ProgressEntry {
  _id: string;
  user: string;
  date: string;
  weight: number;
  bodyFatPercentage?: number;
  waist?: number;
  chest?: number;
  arm?: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreateProgressEntryRequest {
  date: string;
  weight: number;
  bodyFatPercentage?: number;
  waist?: number;
  chest?: number;
  arm?: number;
}

export type UpdateProgressEntryRequest = Partial<CreateProgressEntryRequest>;

export interface ProgressSummary {
  currentWeight: number | null;
  startingWeight: number | null;
  weightChange: number | null;
  weightChangePercentage: number | null;
  trend: "gaining" | "losing" | "stable" | "no_history";
  latestEntry: ProgressEntry | null;
  totalEntries: number;
}

// ── AI Coach ────────────────────────────────────────────────────────────────────
export * from "./coach.types";

// ── Image Upload ────────────────────────────────────────────────────────────────
export type { UploadedImage } from "../services/upload.service";
