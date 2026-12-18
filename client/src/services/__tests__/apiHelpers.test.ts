import { AxiosError, AxiosHeaders, type AxiosResponse, type InternalAxiosRequestConfig } from "axios";
import {
  applyAuthAndFormDataHeaders,
  isSafeColdStartRetryableRequest,
  shouldRetryColdStartError,
  getSafeHttpStatusMessage,
  getErrorMessage,
} from "../apiHelpers";

function makeAxiosError(status?: number, data?: unknown, code?: string, message = "Error"): AxiosError {
  const headers = new AxiosHeaders();
  const config: InternalAxiosRequestConfig = { headers };
  const response: AxiosResponse | undefined =
    status !== undefined
      ? {
          status,
          statusText: "Status",
          headers,
          config,
          data,
        }
      : undefined;

  return new AxiosError(message, code, config, undefined, response);
}

describe("API Helpers — Idempotent Cold-Start Retries & Safe Error Formatting", () => {
  describe("isSafeColdStartRetryableRequest", () => {
    it("allows a single retry for idempotent GET, HEAD, and OPTIONS requests", () => {
      expect(isSafeColdStartRetryableRequest({ method: "get" })).toBe(true);
      expect(isSafeColdStartRetryableRequest({ method: "HEAD" })).toBe(true);
      expect(isSafeColdStartRetryableRequest({ method: "options" })).toBe(true);
    });

    it("refuses duplicate retries once _retry is marked", () => {
      expect(isSafeColdStartRetryableRequest({ method: "GET", _retry: true })).toBe(false);
    });

    it("refuses automatic retry on non-idempotent POST/PATCH/DELETE mutations without Idempotency-Key", () => {
      expect(isSafeColdStartRetryableRequest({ method: "POST" })).toBe(false);
      expect(isSafeColdStartRetryableRequest({ method: "patch" })).toBe(false);
      expect(isSafeColdStartRetryableRequest({ method: "DELETE" })).toBe(false);
    });

    it("allows cold-start retry on mutations carrying an explicit Idempotency-Key header", () => {
      expect(
        isSafeColdStartRetryableRequest({
          method: "POST",
          headers: { "Idempotency-Key": "uuid-1234" },
        })
      ).toBe(true);
      expect(
        isSafeColdStartRetryableRequest({
          method: "PATCH",
          headers: { "idempotency-key": "uuid-5678" },
        })
      ).toBe(true);
    });
  });

  describe("getSafeHttpStatusMessage & getErrorMessage", () => {
    it("prefers structured backend JSON messages when safe", () => {
      const err = makeAxiosError(503, {
        success: false,
        message: "Food catalog is currently unavailable.",
      });
      expect(getErrorMessage(err)).toBe("Food catalog is currently unavailable.");
    });

    it("never exposes HTML proxy error pages to users", () => {
      const html502 = "<!DOCTYPE html><html><body><h1>502 Bad Gateway</h1></body></html>";
      expect(getSafeHttpStatusMessage(502, html502)).toBe(
        "Service is temporarily unavailable. Please try again shortly."
      );
      const err = makeAxiosError(503, { message: "<html><body>Service Unavailable</body></html>" });
      expect(getErrorMessage(err)).toBe(
        "Service is temporarily unavailable. Please try again shortly."
      );
    });

    it("maps 400, 413, 415, 422, 429, 499, 502, 503, and 504 cleanly without raw axios status messages", () => {
      expect(getErrorMessage(makeAxiosError(400, undefined, undefined, "Request failed with status code 400"))).toMatch(
        /could not be completed/i
      );
      expect(getErrorMessage(makeAxiosError(413, undefined, undefined, "Request failed with status code 413"))).toMatch(
        /too large/i
      );
      expect(getErrorMessage(makeAxiosError(415, undefined, undefined, "Request failed with status code 415"))).toMatch(
        /Unsupported file format/i
      );
      expect(getErrorMessage(makeAxiosError(422, undefined, undefined, "Request failed with status code 422"))).toMatch(
        /could not be processed/i
      );
      expect(getErrorMessage(makeAxiosError(429, undefined, undefined, "Request failed with status code 429"))).toMatch(
        /Too many requests/i
      );
      expect(getErrorMessage(makeAxiosError(499))).toMatch(/cancelled/i);
      expect(getErrorMessage(makeAxiosError(504))).toMatch(/too long to respond/i);
    });

    it("handles client cancellations, timeouts, online network errors, and browser offline state", () => {
      const canceled = makeAxiosError(undefined, undefined, "ERR_CANCELED", "canceled");
      expect(getErrorMessage(canceled)).toBe("Request was cancelled.");

      const timeout = makeAxiosError(undefined, undefined, "ECONNABORTED", "timeout of 15000ms exceeded");
      expect(getErrorMessage(timeout)).toMatch(/timed out/i);

      const offline = makeAxiosError(undefined, undefined, "ERR_NETWORK", "Network Error");
      expect(getErrorMessage(offline)).toMatch(/Unable to connect to BodyForge AI server/i);

      const origNavigator = globalThis.navigator;
      Object.defineProperty(globalThis, "navigator", {
        value: { onLine: false },
        configurable: true,
      });
      try {
        expect(getErrorMessage(offline)).toMatch(/No internet connection detected/i);
      } finally {
        Object.defineProperty(globalThis, "navigator", {
          value: origNavigator,
          configurable: true,
        });
      }
    });
  });

  describe("applyAuthAndFormDataHeaders", () => {
    it("removes default application/json Content-Type on FormData while attaching Bearer JWT", () => {
      const fd = new FormData();
      fd.append("image", new Blob(["jpeg-bytes"], { type: "image/jpeg" }), "meal.jpg");
      const headers = new AxiosHeaders({ "Content-Type": "application/json" });
      const updated = applyAuthAndFormDataHeaders({ data: fd, headers }, "jwt-secret-1");

      expect(updated.headers?.get("Authorization")).toBe("Bearer jwt-secret-1");
      expect(updated.headers?.getContentType()).toBeUndefined();
    });

    it("preserves application/json Content-Type on non-FormData payloads", () => {
      const headers = new AxiosHeaders({ "Content-Type": "application/json" });
      const updated = applyAuthAndFormDataHeaders({ data: { text: "2 eggs" }, headers }, "jwt-secret-1");

      expect(updated.headers?.get("Authorization")).toBe("Bearer jwt-secret-1");
      expect(updated.headers?.getContentType()).toBe("application/json");
    });
  });

  describe("shouldRetryColdStartError", () => {
    function makeMethodTimeoutError(
      method: string,
      headers?: Record<string, string>,
      code: string = "ECONNABORTED",
      message: string = "timeout of 15000ms exceeded",
      status?: number,
    ): AxiosError {
      const reqHeaders = new AxiosHeaders(headers);
      const config: InternalAxiosRequestConfig = { method, headers: reqHeaders };
      const response: AxiosResponse | undefined =
        status !== undefined
          ? { status, statusText: "Status", headers: new AxiosHeaders(), config, data: {} }
          : undefined;
      return new AxiosError(message, code, config, undefined, response);
    }

    it("permits safe GET, HEAD, and OPTIONS cold-start timeout retries", () => {
      expect(shouldRetryColdStartError(makeMethodTimeoutError("GET"))).toBe(true);
      expect(shouldRetryColdStartError(makeMethodTimeoutError("HEAD"))).toBe(true);
      expect(shouldRetryColdStartError(makeMethodTimeoutError("OPTIONS"))).toBe(true);
    });

    it("refuses non-idempotent POST, PATCH, and DELETE retries without Idempotency-Key", () => {
      expect(shouldRetryColdStartError(makeMethodTimeoutError("POST"))).toBe(false);
      expect(shouldRetryColdStartError(makeMethodTimeoutError("PATCH"))).toBe(false);
      expect(shouldRetryColdStartError(makeMethodTimeoutError("DELETE"))).toBe(false);
    });

    it("permits explicit idempotent mutation retries only with Idempotency-Key", () => {
      expect(
        shouldRetryColdStartError(makeMethodTimeoutError("POST", { "Idempotency-Key": "idem-key-1" }))
      ).toBe(true);
      expect(
        shouldRetryColdStartError(makeMethodTimeoutError("PATCH", { "idempotency-key": "idem-key-2" }))
      ).toBe(true);
      expect(
        shouldRetryColdStartError(makeMethodTimeoutError("POST", { "Idempotency-Key": "   " }))
      ).toBe(false);
    });

    it("never retries client cancellations or ordinary HTTP error responses", () => {
      expect(
        shouldRetryColdStartError(makeMethodTimeoutError("GET", undefined, "ERR_CANCELED", "canceled"))
      ).toBe(false);
      expect(
        shouldRetryColdStartError(makeMethodTimeoutError("GET", undefined, "ECONNABORTED", "timeout", 400))
      ).toBe(false);
      expect(
        shouldRetryColdStartError(makeMethodTimeoutError("GET", undefined, "ECONNABORTED", "timeout", 500))
      ).toBe(false);
      expect(
        shouldRetryColdStartError(makeMethodTimeoutError("GET", undefined, "ERR_BAD_REQUEST", "Request failed with status code 404", 404))
      ).toBe(false);
    });
  });
});
