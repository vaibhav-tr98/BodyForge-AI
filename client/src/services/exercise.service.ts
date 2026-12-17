import { api } from "./api";
import type {
  ActivityType,
  BodyPartGroup,
  TargetMuscleGroup,
} from "../types/exerciseTaxonomy";

export interface Exercise {
  id: string;
  name: string;
  category?: string;
  equipment?: string;
  primaryMuscles: string[];
  secondaryMuscles: string[];
  activityType?: ActivityType;
  bodyParts?: BodyPartGroup[];
  targetMuscles?: TargetMuscleGroup[];
  difficulty: "beginner" | "intermediate" | "advanced";
  instructions: string[];
}

export interface PaginatedExercises {
  exercises: Exercise[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface ExerciseSearchParams {
  q?: string;
  bodyPart?: BodyPartGroup | "";
  targetMuscles?: readonly TargetMuscleGroup[];
  activityType?: ActivityType | "";
  muscle?: string;
  equipment?: string;
  difficulty?: "beginner" | "intermediate" | "advanced" | "";
  page?: number;
  limit?: number;
}

export function buildExerciseSearchParams(
  params: ExerciseSearchParams
): URLSearchParams {
  const searchParams = new URLSearchParams();

  const q = params.q?.trim();
  if (q) {
    searchParams.set("q", q);
  }

  if (params.bodyPart) {
    searchParams.set("bodyPart", params.bodyPart);
  }

  if (params.targetMuscles && params.targetMuscles.length > 0) {
    const seen = new Set<TargetMuscleGroup>();
    for (const muscle of params.targetMuscles) {
      if (muscle && !seen.has(muscle)) {
        seen.add(muscle);
        searchParams.append("targetMuscles", muscle);
      }
    }
  }

  if (params.activityType) {
    searchParams.set("activityType", params.activityType);
  }

  const legacyMuscle = params.muscle?.trim();
  if (legacyMuscle) {
    searchParams.set("muscle", legacyMuscle);
  }

  const equipment = params.equipment?.trim();
  if (equipment) {
    searchParams.set("equipment", equipment);
  }

  if (params.difficulty) {
    searchParams.set("difficulty", params.difficulty);
  }

  if (params.page !== undefined) {
    searchParams.set("page", String(params.page));
  }

  if (params.limit !== undefined) {
    searchParams.set("limit", String(params.limit));
  }

  return searchParams;
}

export function buildExerciseQueryKey(params: {
  q: string;
  bodyPart: BodyPartGroup | "";
  targetMuscles: readonly TargetMuscleGroup[];
  activityType?: ActivityType | "";
  equipment: string;
  difficulty: "beginner" | "intermediate" | "advanced" | "";
  page: number;
  limit?: number;
}) {
  return [
    "exercises",
    {
      q: params.q.trim(),
      bodyPart: params.bodyPart,
      targetMuscles: Array.from(new Set(params.targetMuscles)).sort(),
      activityType: params.activityType ?? "",
      equipment: params.equipment.trim(),
      difficulty: params.difficulty,
      page: params.page,
      limit: params.limit ?? 20,
    },
  ] as const;
}

export const getExercises = async (params: ExerciseSearchParams): Promise<PaginatedExercises> => {
  const queryParams = buildExerciseSearchParams(params);
  const response = await api.get<{ success: boolean; data: PaginatedExercises }>("/api/exercises", {
    params: queryParams,
  });
  return response.data.data;
};

export const getExerciseById = async (id: string): Promise<Exercise> => {
  const response = await api.get<{ success: boolean; data: { exercise: Exercise } }>(`/api/exercises/${id}`);
  return response.data.data.exercise;
};
