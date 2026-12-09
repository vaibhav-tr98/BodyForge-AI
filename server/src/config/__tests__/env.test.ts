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
        JWT_SECRET: "test-jwt-secret",
        CLIENT_URL: "http://localhost:5173",
        GEMINI_API_KEY: "test-gemini-key",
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
});
