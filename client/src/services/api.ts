import axios from "axios";
import toast from "react-hot-toast";
import { resolveApiBaseUrl } from "../config/apiConfig";
import {
  applyAuthAndFormDataHeaders,
  getErrorMessage,
  resolveAuthTokenForRequest,
  shouldHandleGlobalUnauthorized,
  shouldRetryColdStartError,
} from "./apiHelpers";
import { queryClient } from "../lib/queryClient";
import { clearBodyForgeCache } from "../lib/queryPersister";

declare module "axios" {
  export interface AxiosRequestConfig {
    /** Pins the request to the JWT captured when the session initiated it. */
    authTokenOverride?: string;
    /** Opts background sync requests out of the global hard redirect on 401. */
    skipUnauthorizedRedirect?: boolean;
  }
}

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

// Attach pinned session token (if provided) or current localStorage JWT, and handle FormData boundaries
api.interceptors.request.use((config) => {
  const storageToken = typeof localStorage !== "undefined" ? localStorage.getItem("token") : null;
  const token = resolveAuthTokenForRequest(config, storageToken);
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

    if (shouldHandleGlobalUnauthorized(error)) {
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
