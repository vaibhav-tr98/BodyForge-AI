import { api } from "./api";
import { MalformedSyncResponseError } from "./apiHelpers";
import type { NutritionRequestOptions } from "./nutrition.service";
import type { ApiResponse } from "../types";
import type {
  CreateMealTemplateRequest,
  MealCategory,
  MealTemplate,
  MealTemplateListResponse,
  QuickLogMealRequest,
  QuickLogMealResponse,
  RecentMeal,
  UpdateMealTemplateRequest,
} from "../types/mealTemplate.types";

export const listMealTemplates = async (params?: {
  favoritesOnly?: boolean;
  category?: MealCategory;
  page?: number;
  limit?: number;
}): Promise<MealTemplateListResponse> => {
  const query = new URLSearchParams();
  if (params?.favoritesOnly) query.set("favoritesOnly", "true");
  if (params?.category) query.set("category", params.category);
  if (params?.page) query.set("page", String(params.page));
  if (params?.limit) query.set("limit", String(params.limit));
  const qs = query.toString();
  const response = await api.get<ApiResponse<MealTemplateListResponse>>(
    `/api/nutrition/meal-templates${qs ? `?${qs}` : ""}`
  );
  if (!response.data.data) {
    throw new Error(response.data.message || "Failed to load meal templates");
  }
  return response.data.data;
};

export const getMealTemplate = async (id: string): Promise<MealTemplate> => {
  const response = await api.get<ApiResponse<MealTemplate>>(
    `/api/nutrition/meal-templates/${encodeURIComponent(id)}`
  );
  if (!response.data.data) {
    throw new Error(response.data.message || "Failed to load meal template");
  }
  return response.data.data;
};

export const createMealTemplate = async (
  payload: CreateMealTemplateRequest
): Promise<MealTemplate> => {
  const response = await api.post<ApiResponse<MealTemplate>>(
    "/api/nutrition/meal-templates",
    payload
  );
  if (!response.data.data) {
    throw new Error(response.data.message || "Failed to create meal template");
  }
  return response.data.data;
};

export const updateMealTemplate = async (
  id: string,
  payload: UpdateMealTemplateRequest
): Promise<MealTemplate> => {
  const response = await api.patch<ApiResponse<MealTemplate>>(
    `/api/nutrition/meal-templates/${encodeURIComponent(id)}`,
    payload
  );
  if (!response.data.data) {
    throw new Error(response.data.message || "Failed to update meal template");
  }
  return response.data.data;
};

export const setMealTemplateFavorite = async (
  id: string,
  isFavorite: boolean
): Promise<MealTemplate> => {
  const response = await api.patch<ApiResponse<MealTemplate>>(
    `/api/nutrition/meal-templates/${encodeURIComponent(id)}/favorite`,
    { isFavorite }
  );
  if (!response.data.data) {
    throw new Error(response.data.message || "Failed to update favorite status");
  }
  return response.data.data;
};

export const deleteMealTemplate = async (id: string): Promise<void> => {
  await api.delete(`/api/nutrition/meal-templates/${encodeURIComponent(id)}`);
};

export const getRecentMeals = async (limit: number = 10): Promise<RecentMeal[]> => {
  const response = await api.get<ApiResponse<RecentMeal[]>>(
    `/api/nutrition/recent-meals?limit=${limit}`
  );
  return response.data.data || [];
};

export const quickLogMeal = async (
  payload: QuickLogMealRequest,
  options?: NutritionRequestOptions
): Promise<QuickLogMealResponse> => {
  const response = await api.post<ApiResponse<QuickLogMealResponse>>(
    "/api/nutrition/quick-log",
    payload,
    options
  );
  const data =
    response?.data && typeof response.data === "object"
      ? (response.data as ApiResponse<QuickLogMealResponse>).data
      : undefined;
  if (
    !data ||
    typeof data !== "object" ||
    !Array.isArray(data.entries) ||
    data.entries.length === 0 ||
    data.entries.some(
      (entry) => !entry || typeof entry !== "object" || typeof entry._id !== "string" || !entry._id.trim()
    )
  ) {
    throw new MalformedSyncResponseError("Server returned an invalid meal quick-log response.");
  }
  return data;
};
