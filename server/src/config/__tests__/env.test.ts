describe("Environment Configuration (AI_VISION_MODEL allowlist)", () => {
  const ORIGINAL_ENV = process.env;

  beforeEach(() => {
    jest.resetModules();
    process.env = {
      ...ORIGINAL_ENV,
      NODE_ENV: "test",
    };
    delete process.env.AI_VISION_MODEL;
  });

  afterAll(() => {
    process.env = ORIGINAL_ENV;
  });

  it("defaults AI_VISION_MODEL to gemini-3.6-flash when unset or blank", () => {
    jest.isolateModules(() => {
      const { env, DEFAULT_AI_VISION_MODEL } = require("../env");
      expect(DEFAULT_AI_VISION_MODEL).toBe("gemini-3.6-flash");
      expect(env.aiVisionModel).toBe("gemini-3.6-flash");
    });

    process.env.AI_VISION_MODEL = "   ";
    jest.isolateModules(() => {
      const { env } = require("../env");
      expect(env.aiVisionModel).toBe("gemini-3.6-flash");
    });
  });

  it("accepts approved AI_VISION_MODEL overrides from the allowlist", () => {
    process.env.AI_VISION_MODEL = "  gemini-3.8-flash  ";
    jest.isolateModules(() => {
      const { env } = require("../env");
      expect(env.aiVisionModel).toBe("gemini-3.8-flash");
    });
  });

  it("throws a clear configuration error for invalid or deprecated AI_VISION_MODEL values", () => {
    for (const invalidModel of [
      "gemini-1.5-flash",
      "gemini-2.5-flash",
      "gpt-4o",
      "unknown-vision-model",
    ]) {
      process.env.AI_VISION_MODEL = invalidModel;
      expect(() => {
        jest.isolateModules(() => {
          require("../env");
        });
      }).toThrow(/Invalid AI_VISION_MODEL/);
    }
  });

  it("resolves nodeEnv strictly and fails safe to production for unset or invalid NODE_ENV (F7)", () => {
    const cases: Array<{ raw: string | undefined; expected: string }> = [
      { raw: "development", expected: "development" },
      { raw: "staging", expected: "staging" },
      { raw: "production", expected: "production" },
      { raw: "test", expected: "test" },
      { raw: undefined, expected: "production" },
      { raw: "invalid-env-name", expected: "production" },
    ];

    for (const testCase of cases) {
      jest.resetModules();
      process.env = {
        ...ORIGINAL_ENV,
        MONGO_URI: "mongodb://localhost:27017/test-db",
        JWT_SECRET: "prod_test_strong_jwt_secret_minimum_32_characters_!",
        CLIENT_URL: "http://localhost:5173",
        GEMINI_API_KEY: "valid_dummy_gemini_key_fixture_value_1234567890",
      };
      if (testCase.raw === undefined) {
        delete process.env.NODE_ENV;
      } else {
        process.env.NODE_ENV = testCase.raw;
      }

      jest.isolateModules(() => {
        const { env } = require("../env");
        expect(env.nodeEnv).toBe(testCase.expected);
      });
    }
  });

  it("rejects weak or placeholder JWT_SECRET and placeholder credentials in production and staging without leaking values", () => {
    for (const mode of ["production", "staging"] as const) {
      const weakSecret = "too-short-secret-123";
      jest.resetModules();
      process.env = {
        ...ORIGINAL_ENV,
        NODE_ENV: mode,
        MONGO_URI: "mongodb://localhost:27017/prod-db",
        JWT_SECRET: weakSecret,
        CLIENT_URL: "https://app.example.com",
        GEMINI_API_KEY: "valid_dummy_gemini_key_fixture_value_1234567890",
      };
      expect(() => {
        jest.isolateModules(() => {
          require("../env");
        });
      }).toThrow(/JWT_SECRET: must be at least 32 characters/);

      for (const placeholderJwt of [
        "your_jwt_secret_minimum_length_32_chars_testing",
        "changeme_please_replace_this_minimum_32_chars_!",
        "fallback_secret",
      ]) {
        jest.resetModules();
        process.env = {
          ...ORIGINAL_ENV,
          NODE_ENV: mode,
          MONGO_URI: "mongodb://localhost:27017/prod-db",
          JWT_SECRET: placeholderJwt,
          CLIENT_URL: "https://app.example.com",
          GEMINI_API_KEY: "valid_dummy_gemini_key_fixture_value_1234567890",
        };
        let caughtErr: Error | null = null;
        try {
          jest.isolateModules(() => {
            require("../env");
          });
        } catch (err) {
          caughtErr = err as Error;
        }
        expect(caughtErr).not.toBeNull();
        expect(caughtErr?.message).toMatch(/placeholder or insecure credential value/);
        expect(caughtErr?.message).not.toContain(placeholderJwt);
      }

      const placeholderGemini = "your_gemini_api_key_placeholder";
      jest.resetModules();
      process.env = {
        ...ORIGINAL_ENV,
        NODE_ENV: mode,
        MONGO_URI: "mongodb://localhost:27017/prod-db",
        JWT_SECRET: "prod_test_strong_jwt_secret_minimum_32_characters_!",
        CLIENT_URL: "https://app.example.com",
        GEMINI_API_KEY: placeholderGemini,
      };
      let geminiErr: Error | null = null;
      try {
        jest.isolateModules(() => {
          require("../env");
        });
      } catch (err) {
        geminiErr = err as Error;
      }
      expect(geminiErr).not.toBeNull();
      expect(geminiErr?.message).toContain("GEMINI_API_KEY");
      expect(geminiErr?.message).not.toContain(placeholderGemini);

      jest.resetModules();
      process.env = {
        ...ORIGINAL_ENV,
        NODE_ENV: mode,
        MONGO_URI: "invalid-uri-without-mongo-scheme",
        JWT_SECRET: "prod_test_strong_jwt_secret_minimum_32_characters_!",
        CLIENT_URL: "https://app.example.com",
        GEMINI_API_KEY: "valid_dummy_gemini_key_fixture_value_1234567890",
      };
      expect(() => {
        jest.isolateModules(() => {
          require("../env");
        });
      }).toThrow(/must be a valid MongoDB URI/);
    }
  });

  it("parses RATE_LIMIT_* environment overrides cleanly with safe defaults", () => {
    jest.resetModules();
    process.env = {
      ...ORIGINAL_ENV,
      NODE_ENV: "test",
      RATE_LIMIT_API_MAX: "2500",
      RATE_LIMIT_AUTH_MAX: "12",
      RATE_LIMIT_ANALYTICS_MAX: "45",
      RATE_LIMIT_CONVERSATION_MAX: "15",
    };

    jest.isolateModules(() => {
      const { env } = require("../env");
      expect(env.rateLimitApiMax).toBe(2500);
      expect(env.rateLimitAuthMax).toBe(12);
      expect(env.rateLimitAnalyticsMax).toBe(45);
      expect(env.rateLimitConversationMax).toBe(15);
    });
  });
});
