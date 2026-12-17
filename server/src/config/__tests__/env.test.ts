describe("Environment Configuration (AI_VISION_MODEL allowlist)", () => {
  const ORIGINAL_ENV = process.env;

  beforeEach(() => {
    jest.resetModules();
    process.env = {
      ...ORIGINAL_ENV,
      NODE_ENV: "test",
    };
    delete process.env.AI_MODEL;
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
    for (const [raw, expected] of [
      ["gemini-3.6-flash", "gemini-3.6-flash"],
      ["  gemini-3.8-flash  ", "gemini-3.8-flash"],
      ["gemini-3.5-flash-lite", "gemini-3.5-flash-lite"],
      ["  gemini-3.5-flash-lite  ", "gemini-3.5-flash-lite"],
    ] as const) {
      process.env.AI_VISION_MODEL = raw;
      jest.isolateModules(() => {
        const { env } = require("../env");
        expect(env.aiVisionModel).toBe(expected);
      });
    }
  });

  it("defaults AI_MODEL to gemini-3.6-flash and accepts gemini-3.5-flash-lite override", () => {
    jest.isolateModules(() => {
      const { env } = require("../env");
      expect(env.aiModel).toBe("gemini-3.6-flash");
    });

    process.env.AI_MODEL = "   ";
    jest.isolateModules(() => {
      const { env } = require("../env");
      expect(env.aiModel).toBe("gemini-3.6-flash");
    });

    process.env.AI_MODEL = "  gemini-3.5-flash-lite  ";
    jest.isolateModules(() => {
      const { env } = require("../env");
      expect(env.aiModel).toBe("gemini-3.5-flash-lite");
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
        CLIENT_URL: "https://app.example.com",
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

  it("skips dotenv.config during Jest runtime even when NODE_ENV is unset and invokes it outside Jest runtime", () => {
    jest.resetModules();
    process.env = {
      ...ORIGINAL_ENV,
      MONGO_URI: "mongodb://localhost:27017/test-db",
      JWT_SECRET: "prod_test_strong_jwt_secret_minimum_32_characters_!",
      CLIENT_URL: "https://app.example.com",
      GEMINI_API_KEY: "valid_dummy_gemini_key_fixture_value_1234567890",
    };
    delete process.env.NODE_ENV;
    expect(process.env.JEST_WORKER_ID).toBeDefined();

    jest.isolateModules(() => {
      const dotenv = require("dotenv");
      const configSpy = jest.spyOn(dotenv, "config");
      try {
        const { env } = require("../env");
        expect(configSpy).not.toHaveBeenCalled();
        expect(env.nodeEnv).toBe("production");
      } finally {
        configSpy.mockRestore();
      }
    });

    jest.resetModules();
    process.env = {
      ...ORIGINAL_ENV,
      NODE_ENV: "development",
      MONGO_URI: "mongodb://localhost:27017/dev-db",
      JWT_SECRET: "dev_secret_only",
      CLIENT_URL: "http://localhost:5173",
      GEMINI_API_KEY: "dev_gemini_key_fixture",
    };
    delete process.env.JEST_WORKER_ID;

    jest.isolateModules(() => {
      const dotenv = require("dotenv");
      const configSpy = jest
        .spyOn(dotenv, "config")
        .mockImplementation(() => ({ parsed: {} }));
      try {
        const { env } = require("../env");
        expect(configSpy).toHaveBeenCalledTimes(1);
        expect(env.nodeEnv).toBe("development");
      } finally {
        configSpy.mockRestore();
      }
    });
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

  describe("CLIENT_URL validation and normalization matrix", () => {
    it("preserves HTTP localhost origins in development and test", () => {
      for (const mode of ["development", "test"] as const) {
        jest.resetModules();
        process.env = {
          ...ORIGINAL_ENV,
          NODE_ENV: mode,
          MONGO_URI: "mongodb://localhost:27017/dev-db",
          JWT_SECRET: "dev_secret_only",
          CLIENT_URL: "http://localhost:5173/",
          GEMINI_API_KEY: "dev_gemini_key_fixture",
        };

        jest.isolateModules(() => {
          const { env } = require("../env");
          expect(env.clientUrl).toBe("http://localhost:5173");
        });
      }

      jest.resetModules();
      process.env = {
        ...ORIGINAL_ENV,
        NODE_ENV: "test",
        CLIENT_URL: "",
      };
      jest.isolateModules(() => {
        const { env } = require("../env");
        expect(env.clientUrl).toBe("test-dummy-CLIENT_URL");
      });
    });

    it("accepts and normalizes valid HTTPS CLIENT_URL values in staging and production", () => {
      for (const testCase of [
        { mode: "staging" as const, raw: "https://staging.example.com", expected: "https://staging.example.com" },
        { mode: "staging" as const, raw: "https://staging.example.com/", expected: "https://staging.example.com" },
        { mode: "staging" as const, raw: "https://staging.example.com:8443/", expected: "https://staging.example.com:8443" },
        { mode: "production" as const, raw: "https://app.example.com", expected: "https://app.example.com" },
        { mode: "production" as const, raw: "https://App.Example.com/", expected: "https://app.example.com" },
      ]) {
        jest.resetModules();
        process.env = {
          ...ORIGINAL_ENV,
          NODE_ENV: testCase.mode,
          MONGO_URI: "mongodb://localhost:27017/db",
          JWT_SECRET: "prod_test_strong_jwt_secret_minimum_32_characters_!",
          CLIENT_URL: testCase.raw,
          GEMINI_API_KEY: "valid_dummy_gemini_key_fixture_value_1234567890",
        };

        jest.isolateModules(() => {
          const { env } = require("../env");
          expect(env.clientUrl).toBe(testCase.expected);
        });
      }
    });

    it("rejects HTTP, localhost, loopback, paths, queries, malformed, credentialed, and fragmented CLIENT_URLs in staging and production without echoing the value", () => {
      const invalidCases: Array<{ mode: "staging" | "production"; url: string; reason: RegExp }> = [
        { mode: "staging", url: "http://staging.example.com", reason: /HTTPS protocol/ },
        { mode: "staging", url: "http://localhost:5173", reason: /HTTPS protocol/ },
        { mode: "staging", url: "https://localhost:5173", reason: /localhost or loopback/ },
        { mode: "staging", url: "https://sub.localhost", reason: /localhost or loopback/ },
        { mode: "staging", url: "https://127.0.0.1", reason: /localhost or loopback/ },
        { mode: "staging", url: "https://127.0.0.2:8443", reason: /localhost or loopback/ },
        { mode: "staging", url: "https://[::1]", reason: /localhost or loopback/ },
        { mode: "staging", url: "https://0.0.0.0", reason: /localhost or loopback/ },
        { mode: "staging", url: "https://staging-internal.example.com/app", reason: /without a path/ },
        { mode: "staging", url: "https://staging-internal.example.com/?next=/home", reason: /query string/ },
        { mode: "production", url: "http://app.example.com", reason: /HTTPS protocol/ },
        { mode: "production", url: "http://localhost:5173", reason: /HTTPS protocol/ },
        { mode: "production", url: "https://127.0.0.1:5173", reason: /localhost or loopback/ },
        { mode: "production", url: "https://secret-internal.example.com/login/", reason: /without a path/ },
        { mode: "production", url: "https://secret-internal.example.com//", reason: /without a path/ },
        { mode: "production", url: "https://secret-internal.example.com?env=prod", reason: /query string/ },
        { mode: "production", url: "https://secret-internal.example.com/?", reason: /query string/ },
        { mode: "production", url: "not-a-valid-url", reason: /valid HTTPS URL/ },
        { mode: "production", url: "https://", reason: /valid HTTPS URL/ },
        { mode: "production", url: "https://user:pass@secret-internal.example.com", reason: /must not contain credentials/ },
        { mode: "production", url: "https://:@secret-internal.example.com", reason: /must not contain credentials/ },
        { mode: "production", url: "https://secret-internal.example.com#fragment", reason: /must not contain a fragment/ },
        { mode: "production", url: "https://secret-internal.example.com/#", reason: /must not contain a fragment/ },
      ];

      for (const testCase of invalidCases) {
        jest.resetModules();
        process.env = {
          ...ORIGINAL_ENV,
          NODE_ENV: testCase.mode,
          MONGO_URI: "mongodb://localhost:27017/db",
          JWT_SECRET: "prod_test_strong_jwt_secret_minimum_32_characters_!",
          CLIENT_URL: testCase.url,
          GEMINI_API_KEY: "valid_dummy_gemini_key_fixture_value_1234567890",
        };

        let caught: Error | null = null;
        try {
          jest.isolateModules(() => {
            require("../env");
          });
        } catch (err) {
          caught = err as Error;
        }

        expect(caught).not.toBeNull();
        expect(caught?.message).toMatch(testCase.reason);
        expect(caught?.message).not.toContain(testCase.url);
        expect(caught?.message).not.toContain("secret-internal.example.com");
      }
    });
  });
});
