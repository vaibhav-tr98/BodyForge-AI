import axios from "axios";
import toast from "react-hot-toast";
import { resolveApiBaseUrl } from "../config/apiConfig";
import {
  applyAuthAndFormDataHeaders,
  getErrorMessage,
  shouldRetryColdStartError,
} from "./apiHelpers";
import { queryClient } from "../lib/queryClient";
import { clearBodyForgeCache } from "../lib/queryPersister";

export { getErrorMessage };

const API_URL = resolveApiBaseUrl(import.meta.env.VITE_API_URL, import.meta.env.PROD);

export const api = axios.create({
  baseURL: API_URL,
  headers: { "Content-Type": "application/json" },
  timeout: 15000,
});

let unauthorizedHandler: (() => Promise<void> | void) | null = null;
let isHandlingUnauthorized = false;

export function registerUnauthorizedHandler(handler: (() => Promise<void> | void) | null) {
  unauthorizedHandler = handler;
}

// Attach JWT from localStorage on every request and let the browser generate multipart boundaries for FormData
api.interceptors.request.use((config) => {
  const token = typeof localStorage !== "undefined" ? localStorage.getItem("token") : null;
  return applyAuthAndFormDataHeaders(config, token);
});

// Handle safe idempotent cold-start timeouts and 401 session cleanup globally
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error?.config;

    // Only retry safe idempotent requests on cold-start timeout
    if (shouldRetryColdStartError(error) && originalRequest) {
      originalRequest._retry = true;
      toast.loading("Waking up server... this may take up to 60 seconds.", { id: "cold-start-toast" });

      // Increase timeout for the retry to give Render time to spin up
      originalRequest.timeout = 60000;

      try {
        const response = await api(originalRequest);
        toast.success("Server is awake!", { id: "cold-start-toast" });
        return response;
      } catch (retryError) {
        toast.dismiss("cold-start-toast");
        return Promise.reject(retryError);
      }
    }

    if (error?.response?.status === 401) {
      if (
        typeof window !== "undefined" &&
        window.location.pathname !== "/login" &&
        window.location.pathname !== "/register" &&
        !isHandlingUnauthorized
      ) {
        isHandlingUnauthorized = true;
        try {
          if (typeof localStorage !== "undefined") {
            localStorage.removeItem("token");
          }
          if (unauthorizedHandler) {
            await unauthorizedHandler();
          } else {
            queryClient.clear();
            await clearBodyForgeCache().catch(() => undefined);
          }
        } finally {
          window.location.href = "/login";
        }
      }
    }

    return Promise.reject(error);
  }
);
