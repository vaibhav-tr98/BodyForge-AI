import { resolveApiBaseUrl } from "../apiConfig";

describe("resolveApiBaseUrl (Vercel / Production Safety)", () => {
  it("falls back to http://localhost:5000 only in non-production builds", () => {
    expect(resolveApiBaseUrl(undefined, false)).toBe("http://localhost:5000");
    expect(resolveApiBaseUrl("   ", false)).toBe("http://localhost:5000");
    expect(resolveApiBaseUrl("http://localhost:5000/", false)).toBe("http://localhost:5000");
  });

  it("throws an explicit error when VITE_API_URL is missing in production builds", () => {
    expect(() => resolveApiBaseUrl(undefined, true)).toThrow(
      /VITE_API_URL must be defined for production builds/
    );
    expect(() => resolveApiBaseUrl("", true)).toThrow(
      /VITE_API_URL must be defined for production builds/
    );
  });

  it("throws when VITE_API_URL targets localhost in production builds", () => {
    expect(() => resolveApiBaseUrl("http://localhost:5000", true)).toThrow(
      /cannot target localhost in production builds/
    );
    expect(() => resolveApiBaseUrl("http://127.0.0.1:5000/", true)).toThrow(
      /cannot target localhost in production builds/
    );
  });

  it("normalizes trailing slashes for valid production backend URLs", () => {
    expect(resolveApiBaseUrl("https://bodyforge-api.onrender.com/", true)).toBe(
      "https://bodyforge-api.onrender.com"
    );
  });
});
