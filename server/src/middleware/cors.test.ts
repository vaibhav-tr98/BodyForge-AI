import request from "supertest";
import express from "express";
import app, { compilePreviewOriginRegex, TRUSTED_CAPACITOR_NATIVE_ORIGINS } from "../app";

describe("CORS Middleware", () => {
  it("allows production origin", async () => {
    const res = await request(app)
      .options("/health")
      .set("Origin", "https://body-forge-ai-eight.vercel.app");

    expect(res.headers["access-control-allow-origin"]).toBe("https://body-forge-ai-eight.vercel.app");
  });

  it("allows configured CLIENT_URL origin", async () => {
    const res = await request(app)
      .options("/health")
      .set("Origin", process.env.CLIENT_URL || "http://localhost:5173");

    expect(res.headers["access-control-allow-origin"]).toBe(process.env.CLIENT_URL || "http://localhost:5173");
  });

  it("allows legitimate BodyForge preview origin", async () => {
    const res = await request(app)
      .options("/health")
      .set("Origin", "https://body-forge-1234abc-vaibhav-tripathi-s-projects.vercel.app");

    expect(res.headers["access-control-allow-origin"]).toBe("https://body-forge-1234abc-vaibhav-tripathi-s-projects.vercel.app");
  });

  it("allows another legitimate BodyForge preview origin", async () => {
    const res = await request(app)
      .options("/health")
      .set("Origin", "https://body-forge-xyz789-vaibhav-tripathi-s-projects.vercel.app");

    expect(res.headers["access-control-allow-origin"]).toBe("https://body-forge-xyz789-vaibhav-tripathi-s-projects.vercel.app");
  });

  it("rejects unrelated Vercel application", async () => {
    const res = await request(app)
      .options("/health")
      .set("Origin", "https://random-project.vercel.app");

    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
    // Verify it doesn't return a 500 error
    expect(res.status).not.toBe(500);
  });

  it("rejects completely unrelated website", async () => {
    const res = await request(app)
      .options("/health")
      .set("Origin", "https://example.com");

    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
    expect(res.status).not.toBe(500);
  });

  it("allows local development origin", async () => {
    // Assuming NODE_ENV=test (which defaults to behaving like dev for localhost)
    const res = await request(app)
      .options("/health")
      .set("Origin", "http://localhost:5175");

    expect(res.headers["access-control-allow-origin"]).toBe("http://localhost:5175");
  });

  it("allows request without Origin", async () => {
    const res = await request(app)
      .get("/health"); // No Origin header

    expect(res.status).toBe(200);
    // Usually no access-control-allow-origin is set if no Origin is sent, or it's allowed.
    expect(res.body.success).toBe(true);
  });

  it("ensures /health remains 200", async () => {
    const res = await request(app).get("/health");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, status: "ok" });
  });

  it("ensures /ready remains 200 or 503 depending on DB (does not crash from CORS)", async () => {
    const res = await request(app).get("/ready");
    // Depending on DB connection state it could be 200 or 503.
    expect([200, 503]).toContain(res.status);
  });

  it("ensures /api/auth/login responds normally (e.g. 400 validation error) when called from an allowed origin", async () => {
    const res = await request(app)
      .post("/api/auth/login")
      .set("Origin", "https://body-forge-ai-eight.vercel.app")
      .send({});

    // Should be a 400 Bad Request because of missing fields, not 500
    expect(res.status).toBe(400);
    expect(res.headers["access-control-allow-origin"]).toBe("https://body-forge-ai-eight.vercel.app");
  });

  it("ensures /api/auth/login does not crash (no 500) when called from an unallowed origin", async () => {
    const res = await request(app)
      .post("/api/auth/login")
      .set("Origin", "https://malicious-site.com")
      .send({});

    // Should be a 400 Bad Request because of missing fields, but without CORS headers.
    // It should NOT be a 500 Internal Server Error.
    expect(res.status).toBe(400);
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
  });

  describe("Environment-specific CORS isolation and preview regex hardening", () => {
    const originalEnv = { ...process.env };

    const loadIsolatedApp = (overrides: Record<string, string>): express.Application => {
      jest.resetModules();
      process.env = {
        ...originalEnv,
        MONGO_URI: "mongodb://localhost:27017/test-db",
        JWT_SECRET: "prod_test_strong_jwt_secret_minimum_32_characters_!",
        GEMINI_API_KEY: "valid_dummy_gemini_key_fixture_value_1234567890",
        ...overrides,
      };
      let isolatedApp: express.Application | undefined;
      jest.isolateModules(() => {
        isolatedApp = require("../app").default;
      });
      return isolatedApp!;
    };

    afterEach(() => {
      process.env = originalEnv;
    });

    it("enforces staging CORS isolation and rejects legacy production and localhost origins", async () => {
      const stagingApp = loadIsolatedApp({
        NODE_ENV: "staging",
        CLIENT_URL: "https://staging.example.com/",
      });

      const stagingAllowedPreflight = await request(stagingApp)
        .options("/api/auth/login")
        .set("Origin", "https://staging.example.com")
        .set("Access-Control-Request-Method", "POST")
        .set("Access-Control-Request-Headers", "Authorization,Content-Type");
      expect(stagingAllowedPreflight.headers["access-control-allow-origin"]).toBe(
        "https://staging.example.com"
      );
      expect(stagingAllowedPreflight.headers["access-control-allow-credentials"]).toBe("true");
      expect(stagingAllowedPreflight.headers["access-control-allow-headers"]).toContain("Authorization");

      const stagingApprovedPreview = await request(stagingApp)
        .options("/health")
        .set("Origin", "https://body-forge-pr42-vaibhav-tripathi-s-projects.vercel.app");
      expect(stagingApprovedPreview.headers["access-control-allow-origin"]).toBe(
        "https://body-forge-pr42-vaibhav-tripathi-s-projects.vercel.app"
      );

      // Staging must NOT implicitly trust the production Vercel origin
      const stagingProdOrigin = await request(stagingApp)
        .options("/health")
        .set("Origin", "https://body-forge-ai-eight.vercel.app");
      expect(stagingProdOrigin.headers["access-control-allow-origin"]).toBeUndefined();
      expect(stagingProdOrigin.status).not.toBe(500);

      for (const rejectedOrigin of [
        "http://localhost:5173",
        "https://random-project.vercel.app",
        "https://untrusted.example.com",
        "http://staging.example.com",
      ]) {
        const res = await request(stagingApp).options("/health").set("Origin", rejectedOrigin);
        expect(res.headers["access-control-allow-origin"]).toBeUndefined();
        expect(res.status).not.toBe(500);
      }

      const stagingNoOrigin = await request(stagingApp).get("/health");
      expect(stagingNoOrigin.status).toBe(200);
      expect(stagingNoOrigin.headers["access-control-allow-origin"]).toBeUndefined();
    });

    it("preserves production CLIENT_URL, legacy production origin, and development localhost rules", async () => {
      const prodApp = loadIsolatedApp({
        NODE_ENV: "production",
        CLIENT_URL: "https://custom-prod.example.com",
      });

      const prodConfiguredRes = await request(prodApp)
        .options("/health")
        .set("Origin", "https://custom-prod.example.com");
      expect(prodConfiguredRes.headers["access-control-allow-origin"]).toBe(
        "https://custom-prod.example.com"
      );

      const prodLegacyRes = await request(prodApp)
        .options("/health")
        .set("Origin", "https://body-forge-ai-eight.vercel.app");
      expect(prodLegacyRes.headers["access-control-allow-origin"]).toBe(
        "https://body-forge-ai-eight.vercel.app"
      );

      const prodLocalhostRes = await request(prodApp)
        .options("/health")
        .set("Origin", "http://localhost:5173");
      expect(prodLocalhostRes.headers["access-control-allow-origin"]).toBeUndefined();

      const devApp = loadIsolatedApp({
        NODE_ENV: "development",
        CLIENT_URL: "http://localhost:5173",
      });
      const devLocalRes = await request(devApp)
        .options("/health")
        .set("Origin", "http://localhost:5173");
      expect(devLocalRes.headers["access-control-allow-origin"]).toBe("http://localhost:5173");
    });

    it("supports narrower project-scoped staging preview regex overrides", async () => {
      const narrowStagingApp = loadIsolatedApp({
        NODE_ENV: "staging",
        CLIENT_URL: "https://staging.example.com",
        VERCEL_PREVIEW_ORIGIN_PATTERN:
          "^https:\\/\\/body-forge-staging-[a-z0-9-]+-vaibhav-tripathi-s-projects\\.vercel\\.app$",
      });
      const narrowPreviewAllowed = await request(narrowStagingApp)
        .options("/health")
        .set("Origin", "https://body-forge-staging-pr7-vaibhav-tripathi-s-projects.vercel.app");
      expect(narrowPreviewAllowed.headers["access-control-allow-origin"]).toBe(
        "https://body-forge-staging-pr7-vaibhav-tripathi-s-projects.vercel.app"
      );
      const nonStagingPreviewRejected = await request(narrowStagingApp)
        .options("/health")
        .set("Origin", "https://body-forge-other-pr7-vaibhav-tripathi-s-projects.vercel.app");
      expect(nonStagingPreviewRejected.headers["access-control-allow-origin"]).toBeUndefined();
    });

    it("rejects broad, unanchored, HTTP, and malformed preview patterns in compilePreviewOriginRegex", () => {
      const dangerousPatterns = [
        "^https://.*$",
        "^https:\\/\\/.*\\.vercel\\.app$",
        "^https://.+$",
        "^https://[^/]+\\.vercel\\.app$",
        "^https://body-forge-.*$",
        "^https:\\/\\/body-forge-.*-vaibhav-tripathi-s-projects\\.vercel\\.app$",
        "^https:\\/\\/body-forge-(a+)+-vaibhav-tripathi-s-projects\\.vercel\\.app$",
        "^https?:\\/\\/body-forge-[a-z0-9-]+-vaibhav-tripathi-s-projects\\.vercel\\.app$",
        "^http:\\/\\/body-forge-[a-z0-9-]+-vaibhav-tripathi-s-projects\\.vercel\\.app$",
        "https://body-forge-abc-vaibhav-tripathi-s-projects.vercel.app",
        "^https://body-forge-abc-vaibhav-tripathi-s-projects\\.vercel\\.app",
        "[unclosed(",
        "   ",
      ];

      for (const badPattern of dangerousPatterns) {
        expect(compilePreviewOriginRegex(badPattern)).toBeNull();
      }
    });

    it.each([
      "^https://.*$",
      "^https:\\/\\/.*\\.vercel\\.app$",
      "https://body-forge-abc-vaibhav-tripathi-s-projects.vercel.app",
      "^http:\\/\\/body-forge-[a-z0-9-]+-vaibhav-tripathi-s-projects\\.vercel\\.app$",
      "[unclosed(",
    ])(
      "fails closed in middleware when VERCEL_PREVIEW_ORIGIN_PATTERN is %s",
      async (badPattern) => {
        const hardenedApp = loadIsolatedApp({
          NODE_ENV: "staging",
          CLIENT_URL: "https://staging.example.com",
          VERCEL_PREVIEW_ORIGIN_PATTERN: badPattern,
        });

        for (const rejectedOrigin of [
          "https://attacker-app.vercel.app",
          "https://evil.example.com",
          "https://unrelated-project-vaibhav-tripathi-s-projects.vercel.app",
          "http://body-forge-1234abc-vaibhav-tripathi-s-projects.vercel.app",
        ]) {
          const res = await request(hardenedApp).options("/health").set("Origin", rejectedOrigin);
          expect(res.headers["access-control-allow-origin"]).toBeUndefined();
          expect(res.status).not.toBe(500);
        }
      }
    );

    describe("Capacitor native origins security boundary", () => {
      it("exposes exact trusted native origins without wildcards", () => {
        expect(TRUSTED_CAPACITOR_NATIVE_ORIGINS).toEqual([
          "https://localhost",
          "capacitor://localhost",
        ]);
      });

      it.each(["staging", "production"] as const)(
        "allows exact Capacitor native origins with credentials and preflight auth headers in %s",
        async (nodeEnv) => {
          const isolatedApp = loadIsolatedApp({
            NODE_ENV: nodeEnv,
            CLIENT_URL: `https://${nodeEnv}.example.com`,
          });

          for (const nativeOrigin of TRUSTED_CAPACITOR_NATIVE_ORIGINS) {
            const preflightRes = await request(isolatedApp)
              .options("/api/activity-sessions")
              .set("Origin", nativeOrigin)
              .set("Access-Control-Request-Method", "POST")
              .set("Access-Control-Request-Headers", "Authorization,Content-Type");

            expect(preflightRes.status).toBeLessThan(400);
            expect(preflightRes.headers["access-control-allow-origin"]).toBe(nativeOrigin);
            expect(preflightRes.headers["access-control-allow-origin"]).not.toBe("*");
            expect(preflightRes.headers["access-control-allow-credentials"]).toBe("true");
            expect(preflightRes.headers["access-control-allow-headers"]).toMatch(/authorization/i);
            expect(preflightRes.headers["access-control-allow-headers"]).toMatch(/content-type/i);
            expect(preflightRes.headers["access-control-allow-methods"]).toContain("GET");
            expect(preflightRes.headers["access-control-allow-methods"]).toContain("POST");
            expect(preflightRes.headers["access-control-allow-methods"]).toContain("PATCH");
            expect(preflightRes.headers["access-control-allow-methods"]).toContain("DELETE");

            // Validation endpoint responds cleanly with exact CORS headers and no 500
            const loginRes = await request(isolatedApp)
              .post("/api/auth/login")
              .set("Origin", nativeOrigin)
              .send({});
            expect(loginRes.status).toBe(400);
            expect(loginRes.headers["access-control-allow-origin"]).toBe(nativeOrigin);
            expect(loginRes.headers["access-control-allow-credentials"]).toBe("true");

            // CORS allowlist never weakens JWT authentication on protected routes
            const unauthActivitiesRes = await request(isolatedApp)
              .get("/api/activities")
              .set("Origin", nativeOrigin);
            expect(unauthActivitiesRes.status).toBe(401);
            expect(unauthActivitiesRes.headers["access-control-allow-origin"]).toBe(nativeOrigin);

            const unauthStartRes = await request(isolatedApp)
              .post("/api/activity-sessions/start")
              .set("Origin", nativeOrigin)
              .send({ activitySlug: "walking" });
            expect(unauthStartRes.status).toBe(401);
            expect(unauthStartRes.headers["access-control-allow-origin"]).toBe(nativeOrigin);
          }
        }
      );

      it.each(["staging", "production"] as const)(
        "rejects trailing slashes, alternative schemes, arbitrary ports, subdomains, wildcards, and null origins in %s",
        async (nodeEnv) => {
          const isolatedApp = loadIsolatedApp({
            NODE_ENV: nodeEnv,
            CLIENT_URL: `https://${nodeEnv}.example.com`,
          });

          const rejectedOrigins = [
            "https://localhost/",
            "capacitor://localhost/",
            "http://localhost",
            "ionic://localhost",
            "app://localhost",
            "https://localhost:5173",
            "https://localhost:8100",
            "http://localhost:5173",
            "capacitor://localhost:8100",
            "https://localhost.evil.com",
            "capacitor://evil.localhost",
            "capacitor://app.example.com",
            "null",
            "*",
            "https://attacker.example.com",
            "https://evil.body-forge-ai-eight.vercel.app",
          ];

          for (const rejectedOrigin of rejectedOrigins) {
            const preflightRes = await request(isolatedApp)
              .options("/api/activity-sessions")
              .set("Origin", rejectedOrigin)
              .set("Access-Control-Request-Method", "GET")
              .set("Access-Control-Request-Headers", "Authorization");

            expect(preflightRes.headers["access-control-allow-origin"]).toBeUndefined();
            expect(preflightRes.headers["access-control-allow-credentials"]).toBeUndefined();
            expect(preflightRes.status).not.toBe(500);

            const getRes = await request(isolatedApp)
              .get("/health")
              .set("Origin", rejectedOrigin);

            expect(getRes.headers["access-control-allow-origin"]).toBeUndefined();
            expect(getRes.headers["access-control-allow-credentials"]).toBeUndefined();
            expect(getRes.status).not.toBe(500);
          }
        }
      );

      it("supports Capacitor native origins alongside existing localhost ports in development without accepting null or trailing slashes", async () => {
        const devApp = loadIsolatedApp({
          NODE_ENV: "development",
          CLIENT_URL: "http://localhost:5173",
        });

        for (const allowedOrigin of [
          ...TRUSTED_CAPACITOR_NATIVE_ORIGINS,
          "http://localhost:5173",
        ]) {
          const res = await request(devApp)
            .options("/api/workouts")
            .set("Origin", allowedOrigin)
            .set("Access-Control-Request-Method", "GET")
            .set("Access-Control-Request-Headers", "Authorization");

          expect(res.headers["access-control-allow-origin"]).toBe(allowedOrigin);
          expect(res.headers["access-control-allow-credentials"]).toBe("true");
          expect(res.headers["access-control-allow-headers"]).toMatch(/authorization/i);
        }

        for (const rejectedOrigin of [
          "https://localhost/",
          "capacitor://localhost/",
          "capacitor://localhost:8100",
          "http://localhost",
          "null",
          "https://evil.example.com",
        ]) {
          const res = await request(devApp)
            .options("/api/workouts")
            .set("Origin", rejectedOrigin);

          expect(res.headers["access-control-allow-origin"]).toBeUndefined();
          expect(res.status).not.toBe(500);
        }
      });
    });
  });
});
