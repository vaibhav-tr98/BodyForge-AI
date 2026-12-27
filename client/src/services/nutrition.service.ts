import { api } from "./api";
import { MalformedSyncResponseError } from "./apiHelpers";
import type { 
  AnalyzeLogResponse,
  NutritionEntry, 
  CreateNutritionEntryRequest, 
  UpdateNutritionEntryRequest, 
  NutritionSummary,
  NutritionHistoryResponse,
  NutritionOverview,
  ApiResponse,
  NutritionFood,
  MealImageAnalysisResponse,
  NutritionTrackingStatus
} from "../types";

export const searchFoods = async (query: string): Promise<NutritionFood[]> => {
  const response = await api.get<ApiResponse<NutritionFood[]>>(
    `/api/nutrition/foods/search?q=${encodeURIComponent(query)}`
  );
  return response.data.data || [];
};

export const getNutritionEntries = async (date: string): Promise<NutritionEntry[]> => {
  const response = await api.get<ApiResponse<NutritionEntry[]>>(`/api/nutrition?date=${date}`);
  return response.data.data || [];
};

export const getNutritionSummary = async (date: string): Promise<NutritionSummary> => {
  const response = await api.get<ApiResponse<NutritionSummary>>(`/api/nutrition/summary?date=${date}`);
  return response.data.data!;
};

export const getNutritionHistory = async (params?: {
  startDate?: string;
  endDate?: string;
  days?: number;
  timezone?: string;
}): Promise<NutritionHistoryResponse> => {
  const query = new URLSearchParams();
  if (params?.startDate) query.append("startDate", params.startDate);
  if (params?.endDate) query.append("endDate", params.endDate);
  if (params?.days) query.append("days", params.days.toString());
  if (params?.timezone) query.append("timezone", params.timezone);
  else if (typeof Intl !== "undefined") {
    query.append("timezone", Intl.DateTimeFormat().resolvedOptions().timeZone);
  }

  const queryString = query.toString();
  const url = `/api/nutrition/history${queryString ? `?${queryString}` : ""}`;
  const response = await api.get<ApiResponse<NutritionHistoryResponse>>(url);
  return response.data.data!;
};

export interface NutritionRequestOptions {
  authTokenOverride?: string;
  skipUnauthorizedRedirect?: boolean;
  signal?: AbortSignal;
}

export const createNutritionEntry = async (
  data: CreateNutritionEntryRequest,
  options?: NutritionRequestOptions
): Promise<NutritionEntry> => {
  const response = await api.post<ApiResponse<NutritionEntry>>(
    "/api/nutrition",
    data,
    options
  );
  const entry =
    response?.data && typeof response.data === "object"
      ? (response.data as ApiResponse<NutritionEntry>).data
      : undefined;
  if (!entry || typeof entry !== "object" || typeof entry._id !== "string" || !entry._id.trim()) {
    throw new MalformedSyncResponseError("Server returned an invalid nutrition entry response.");
  }
  return entry;
};

export const updateNutritionEntry = async (id: string, data: UpdateNutritionEntryRequest): Promise<NutritionEntry> => {
  const response = await api.patch<ApiResponse<NutritionEntry>>(`/api/nutrition/${id}`, data);
  return response.data.data!;
};

export const deleteNutritionEntry = async (id: string): Promise<void> => {
  await api.delete(`/api/nutrition/${id}`);
};

export const getTodayOverview = async (date?: string): Promise<NutritionOverview> => {
  const url = date ? `/api/nutrition/today-overview?date=${date}` : `/api/nutrition/today-overview`;
  const response = await api.get<ApiResponse<NutritionOverview>>(url);
  return response.data.data!;
};

export const updateDayTrackingStatus = async (
  date: string,
  trackingStatus: NutritionTrackingStatus
): Promise<{ date: string; trackingStatus: NutritionTrackingStatus; isDayComplete: boolean }> => {
  const response = await api.put<
    ApiResponse<{ date: string; trackingStatus: NutritionTrackingStatus; isDayComplete: boolean }>
  >("/api/nutrition/day-status", { date, trackingStatus });
  return response.data.data!;
};

export const analyzeLog = async (text: string): Promise<AnalyzeLogResponse> => {
  const response = await api.post<ApiResponse<AnalyzeLogResponse>>(
    `/api/nutrition/analyze-log`,
    { text },
    { timeout: 45000 }
  );
  if (!response.data.success || !response.data.data) {
    throw new Error(response.data.message || "Meal log analysis failed");
  }
  return response.data.data;
};

const ALLOWED_IMAGE_EXTENSION_PATTERN = /\.(jpe?g|png|webp)$/i;

function resolveMealImageFilename(file: File | Blob): string {
  if (file instanceof File && ALLOWED_IMAGE_EXTENSION_PATTERN.test(file.name)) {
    return file.name;
  }
  const mime = (file.type || "").toLowerCase();
  if (mime === "image/png") return "meal.png";
  if (mime === "image/webp") return "meal.webp";
  return "meal.jpg";
}

export const analyzeMealImage = async (
  file: File | Blob,
  options: { signal?: AbortSignal } = {}
): Promise<MealImageAnalysisResponse> => {
  const formData = new FormData();
  formData.append("image", file, resolveMealImageFilename(file));

  const response = await api.post<ApiResponse<MealImageAnalysisResponse>>(
    "/api/nutrition/analyze-meal-image",
    formData,
    {
      signal: options.signal,
      timeout: 55000,
    }
  );

  if (!response.data.success || !response.data.data) {
    throw new Error(response.data.message || "Meal image analysis failed");
  }

  return response.data.data;
};
