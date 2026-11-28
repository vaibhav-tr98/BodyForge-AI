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
});
