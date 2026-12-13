import { AxiosError, AxiosHeaders, type AxiosResponse, type InternalAxiosRequestConfig } from "axios";
import { shouldPersistQuery, shouldRetryQuery } from "../queryClient";
import { SSEStreamError } from "../../services/sseStream.service";

jest.mock("../../services/api", () => ({
  api: {
    defaults: { baseURL: "https://api.bodyforge.example.com" },
  },
}));

function makeHttpError(status: number, code?: string): AxiosError {
  const headers = new AxiosHeaders();
  const config: InternalAxiosRequestConfig = { headers };
  const response: AxiosResponse = {
    status,
    statusText: `HTTP ${status}`,
    headers,
    config,
    data: {},
  };
  return new AxiosError(`HTTP ${status}`, code, config, undefined, response);
}

describe("queryClient — Safe Retries & Persistence Filtering", () => {
  describe("shouldRetryQuery", () => {
    it.each([400, 401, 403, 404, 409, 413, 422, 429, 499, 504])(
      "refuses duplicate React Query retries on HTTP %i",
      (status) => {
        expect(shouldRetryQuery(0, makeHttpError(status))).toBe(false);
        expect(shouldRetryQuery(0, new SSEStreamError("Failed", status))).toBe(false);
      }
    );

    it("refuses retries for canceled requests and when failureCount >= 1", () => {
      const canceled = new AxiosError("canceled", "ERR_CANCELED");
      expect(shouldRetryQuery(0, canceled)).toBe(false);
      expect(shouldRetryQuery(0, new SSEStreamError("aborted", 499, true))).toBe(false);
      expect(shouldRetryQuery(1, makeHttpError(503))).toBe(false);
    });

    it("allows a single retry on transient network or 502/503 server failures", () => {
      expect(shouldRetryQuery(0, new Error("Network Error"))).toBe(true);
      expect(shouldRetryQuery(0, makeHttpError(502))).toBe(true);
      expect(shouldRetryQuery(0, makeHttpError(503))).toBe(true);
    });
  });

  describe("shouldPersistQuery", () => {
    it("persists allowlisted user domain data and excludes AI/recommendation queries", () => {
      const makeQuery = (queryKey: unknown[], status: "success" | "error" = "success") =>
        ({
          queryKey,
          state: { status },
        }) as Parameters<typeof shouldPersistQuery>[0];

      expect(shouldPersistQuery(makeQuery(["workouts"]))).toBe(true);
      expect(shouldPersistQuery(makeQuery(["workoutSession", "s1"]))).toBe(true);
      expect(shouldPersistQuery(makeQuery(["nutrition", "entries", "2026-12-13"]))).toBe(true);
      expect(shouldPersistQuery(makeQuery(["workout", "recommendation", "today"]))).toBe(false);
      expect(shouldPersistQuery(makeQuery(["analytics", "ai"]))).toBe(false);
      expect(shouldPersistQuery(makeQuery(["workouts"], "error"))).toBe(false);
    });
  });
});
