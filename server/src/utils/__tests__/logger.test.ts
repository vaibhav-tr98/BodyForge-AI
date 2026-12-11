import logger, { sanitize } from "../logger";
import { env } from "../../config/env";

const FAKE_JWT =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpZCI6InVzZXItMTIzIiwiaWF0IjoxNzAwMDAwMDAwfQ.dummySignatureValue123";
const FAKE_GEMINI_KEY = "AIzaSyDummyTestGeminiKey1234567890abcdef";

describe("Logger & Secret Redaction", () => {
  const originalLogLevel = env.logLevel;

  afterEach(() => {
    env.logLevel = originalLogLevel;
    jest.restoreAllMocks();
  });

  describe("MongoDB connection strings and credentials", () => {
    it("redacts mongodb+srv and mongodb credentials while preserving host and database name", () => {
      const srvUri =
        "mongodb+srv://bodyforgeUser:s3cr3tPass123@cluster0.example.mongodb.net/bodyforge-ai?retryWrites=true";
      const stdUri = "mongodb://localAdmin:p@ssword99@127.0.0.1:27017/testdb";

      const result = sanitize({
        mongoUri: srvUri,
        MONGO_URI: srvUri,
        mongodb_uri: stdUri,
        connectionString: stdUri,
        nested: {
          message: `Connection failed for ${srvUri} and fallback ${stdUri}`,
          uriObj: new URL(srvUri),
        },
      }) as any;

      expect(result.mongoUri).toBe("[REDACTED]");
      expect(result.MONGO_URI).toBe("[REDACTED]");
      expect(result.mongodb_uri).toBe("[REDACTED]");
      expect(result.connectionString).toBe("[REDACTED]");
      expect(result.nested.message).not.toContain("s3cr3tPass123");
      expect(result.nested.message).not.toContain("bodyforgeUser");
      expect(result.nested.message).not.toContain("p@ssword99");
      expect(result.nested.message).toContain(
        "mongodb+srv://[REDACTED]@cluster0.example.mongodb.net/bodyforge-ai"
      );
      expect(result.nested.message).toContain(
        "mongodb://[REDACTED]@127.0.0.1:27017/testdb"
      );
      expect(result.nested.uriObj).toBe(
        "mongodb+srv://[REDACTED]@cluster0.example.mongodb.net/bodyforge-ai?retryWrites=true"
      );
    });
  });

  describe("Gemini / Google API keys", () => {
    it("redacts AIza keys, URL query parameters, x-goog-api-key headers, and geminiApiKey fields", () => {
      const result = sanitize({
        geminiApiKey: FAKE_GEMINI_KEY,
        GEMINI_API_KEY: FAKE_GEMINI_KEY,
        google_api_key: FAKE_GEMINI_KEY,
        headers: {
          "x-goog-api-key": FAKE_GEMINI_KEY,
          "content-type": "application/json",
        },
        url: `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.6-flash:generateContent?key=${FAKE_GEMINI_KEY}&alt=json`,
        inlineMessage: `Call failed with geminiApiKey=${FAKE_GEMINI_KEY} and ${FAKE_GEMINI_KEY}`,
      }) as any;

      const serialized = JSON.stringify(result);
      expect(serialized).not.toContain(FAKE_GEMINI_KEY);
      expect(serialized).not.toContain("AIza");
      expect(result.geminiApiKey).toBe("[REDACTED]");
      expect(result.GEMINI_API_KEY).toBe("[REDACTED]");
      expect(result.google_api_key).toBe("[REDACTED]");
      expect(result.headers["x-goog-api-key"]).toBe("[REDACTED]");
      expect(result.headers["content-type"]).toBe("application/json");
      expect(result.url).toContain("?key=[REDACTED]&alt=json");
    });
  });

  describe("JWTs and Authorization headers", () => {
    it("redacts Bearer tokens, opaque tokens, Basic auth, raw JWTs, and authorization keys", () => {
      const result = sanitize({
        jwt: FAKE_JWT,
        jwtSecret: "super-secret-jwt-signing-value",
        jwt_secret: "another-secret-signing-value",
        headers: {
          Authorization: `Bearer ${FAKE_JWT}`,
          "proxy-authorization": "Basic dXNlcjpwYXNz",
          "x-request-id": "req-abc-123",
        },
        opaqueBearer: "Bearer opaque_service_token_98765",
        rawJwtInText: `Invalid session for token ${FAKE_JWT}`,
        basicHeaderString: "Authorization: Basic YWRtaW46c2VjcmV0",
        customSchemeHeader: "Authorization: ApiKey custom-secret-key-xyz",
        proseMessage: "Missing bearer header in request",
      }) as any;

      const serialized = JSON.stringify(result);
      expect(serialized).not.toContain(FAKE_JWT);
      expect(serialized).not.toContain("super-secret-jwt-signing-value");
      expect(serialized).not.toContain("another-secret-signing-value");
      expect(serialized).not.toContain("dXNlcjpwYXNz");
      expect(serialized).not.toContain("opaque_service_token_98765");
      expect(serialized).not.toContain("YWRtaW46c2VjcmV0");
      expect(serialized).not.toContain("custom-secret-key-xyz");

      expect(result.jwt).toBe("[REDACTED]");
      expect(result.jwtSecret).toBe("[REDACTED]");
      expect(result.headers.Authorization).toBe("[REDACTED]");
      expect(result.headers["proxy-authorization"]).toBe("[REDACTED]");
      expect(result.headers["x-request-id"]).toBe("req-abc-123");
      expect(result.opaqueBearer).toBe("Bearer [REDACTED]");
      expect(result.rawJwtInText).toBe("Invalid session for token [REDACTED]");
      expect(result.proseMessage).toBe("Missing bearer header in request");
    });
  });

  describe("Cloudinary credentials", () => {
    it("redacts Cloudinary API secrets, keys, and cloudinary:// URLs", () => {
      const cloudUrl = "cloudinary://9876543210:myCloudSecretXYZ@bodyforge-cloud";
      const result = sanitize({
        cloudinaryApiSecret: "myCloudSecretXYZ",
        cloudinary_api_secret: "myCloudSecretXYZ",
        CLOUDINARY_API_SECRET: "myCloudSecretXYZ",
        cloudinaryApiKey: "9876543210",
        cloudinaryUrl: cloudUrl,
        nestedString: `Upload failed against ${cloudUrl}`,
      }) as any;

      const serialized = JSON.stringify(result);
      expect(serialized).not.toContain("myCloudSecretXYZ");
      expect(result.cloudinaryApiSecret).toBe("[REDACTED]");
      expect(result.cloudinary_api_secret).toBe("[REDACTED]");
      expect(result.CLOUDINARY_API_SECRET).toBe("[REDACTED]");
      expect(result.cloudinaryApiKey).toBe("[REDACTED]");
      expect(result.cloudinaryUrl).toBe("[REDACTED]");
      expect(result.nestedString).toBe(
        "Upload failed against cloudinary://[REDACTED]@bodyforge-cloud"
      );
    });
  });

  describe("Passwords, access tokens, refresh tokens, cookies, and JSON strings", () => {
    it("redacts password and token variants across objects and serialized strings", () => {
      const result = sanitize({
        password: "userPass!23",
        newPassword: "newPass!45",
        accessToken: "acc-tok-secret",
        refreshToken: "ref-tok-secret",
        access_token: "acc-snake-secret",
        refresh_token: "ref-snake-secret",
        cookie: "session=cookieSecret123",
        "set-cookie": ["sid=cookieSecret456; HttpOnly"],
        jsonString: `{"password":"inline'Password","refreshToken":"inlineRefTok","userId":"u-1"}`,
      }) as any;

      const serialized = JSON.stringify(result);
      expect(serialized).not.toContain("userPass!23");
      expect(serialized).not.toContain("newPass!45");
      expect(serialized).not.toContain("acc-tok-secret");
      expect(serialized).not.toContain("ref-tok-secret");
      expect(serialized).not.toContain("acc-snake-secret");
      expect(serialized).not.toContain("ref-snake-secret");
      expect(serialized).not.toContain("cookieSecret123");
      expect(serialized).not.toContain("cookieSecret456");
      expect(serialized).not.toContain("inline'Password");
      expect(serialized).not.toContain("inlineRefTok");

      expect(result["set-cookie"]).toBe("[REDACTED]");
      expect(result.jsonString).toContain('"password":"[REDACTED]"');
      expect(result.jsonString).toContain('"refreshToken":"[REDACTED]"');
      expect(result.jsonString).toContain('"userId":"u-1"');
    });
  });

  describe("Nested structures, arrays, Errors, transport objects, and circular references", () => {
    it("sanitizes Error messages, stacks, causes, AggregateError.errors, and strips transport handles", () => {
      const rootCause = new Error(`DB auth error at mongodb+srv://u:pass123@cluster0.mongodb.net/app`);
      const err: any = new Error(
        `Upstream call failed for AIzaSyDummyTestGeminiKey1234567890abcdef and ${FAKE_JWT}`,
        { cause: rootCause }
      );
      err.code = "ERR_UPSTREAM";
      err.statusCode = 502;
      err.config = {
        url: `https://api.example.com/v1?key=${FAKE_GEMINI_KEY}`,
        headers: {
          Authorization: `Bearer ${FAKE_JWT}`,
          "x-request-id": "trace-42",
        },
      };
      err.request = { sensitiveSocketHandle: true };
      err.socket = { fd: 99 };

      const sanitized = sanitize(err, new WeakSet(), { includeStack: true }) as any;
      const serialized = JSON.stringify(sanitized);

      expect(serialized).not.toContain("pass123");
      expect(serialized).not.toContain(FAKE_GEMINI_KEY);
      expect(serialized).not.toContain(FAKE_JWT);
      expect(serialized).not.toContain("sensitiveSocketHandle");

      expect(sanitized.name).toBe("Error");
      expect(sanitized.code).toBe("ERR_UPSTREAM");
      expect(sanitized.statusCode).toBe(502);
      expect(sanitized.message).toContain("[REDACTED]");
      expect(sanitized.stack).toBeDefined();
      expect(sanitized.stack).not.toContain(FAKE_GEMINI_KEY);
      expect(sanitized.cause.message).toBe(
        "DB auth error at mongodb+srv://[REDACTED]@cluster0.mongodb.net/app"
      );
      expect(sanitized.config.headers.Authorization).toBe("[REDACTED]");
      expect(sanitized.config.headers["x-request-id"]).toBe("trace-42");
      expect(sanitized.config.url).toContain("?key=[REDACTED]");
      expect(sanitized.request).toBe("[Omitted]");
      expect(sanitized.socket).toBe("[Omitted]");
    });

    it("handles arrays, Maps, Sets, circular references, and shared sibling references safely", () => {
      const sharedDiagnostic = { userId: "user-42", operation: "sync" };
      const circular: Record<string, unknown> = {
        list: [
          { refreshToken: "secret-ref-1", step: 1 },
          new Set(["ok", `Bearer ${FAKE_JWT}`]),
        ],
        secretMap: new Map([
          ["geminiApiKey", FAKE_GEMINI_KEY],
          ["region", "us-east-1"],
        ]),
        firstRef: sharedDiagnostic,
        secondRef: sharedDiagnostic,
      };
      circular.self = circular;

      const sanitized = sanitize(circular) as any;
      expect(sanitized.self).toBe("[Circular]");
      expect(sanitized.list[0]).toEqual({ refreshToken: "[REDACTED]", step: 1 });
      expect(sanitized.list[1]).toEqual(["ok", "Bearer [REDACTED]"]);
      expect(sanitized.secretMap).toEqual({
        geminiApiKey: "[REDACTED]",
        region: "us-east-1",
      });
      // Non-circular DAG sibling references are preserved
      expect(sanitized.firstRef).toEqual({ userId: "user-42", operation: "sync" });
      expect(sanitized.secondRef).toEqual({ userId: "user-42", operation: "sync" });
    });
  });

  describe("Logger methods, levels, and diagnostic retention", () => {
    it("respects log level filtering and preserves useful non-sensitive diagnostics", () => {
      env.logLevel = "info";
      const debugSpy = jest.spyOn(console, "debug").mockImplementation(() => {});
      const infoSpy = jest.spyOn(console, "info").mockImplementation(() => {});
      const errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});

      logger.debug("Should be suppressed at info level");
      logger.info("Request completed", {
        userId: "user-123",
        publicId: "bodyforge/users/user-123/meals/abc",
        method: "POST",
        path: "/api/nutrition/analyze-meal-image",
        statusCode: 200,
        tokenCount: 450,
        key: "user-123-generateWorkoutPlan-hash",
        latencyMs: 142,
      });

      const nestedErr = new Error(
        `Mongo error mongodb+srv://u:pw123@cluster0.mongodb.net/bodyforge-ai`
      );
      logger.error(
        `Inline secret AIzaSyDummyTestGeminiKey1234567890abcdef failed`,
        nestedErr,
        { headers: { authorization: `Bearer ${FAKE_JWT}` }, operation: "syncWorkouts" }
      );

      expect(debugSpy).not.toHaveBeenCalled();
      expect(infoSpy).toHaveBeenCalledTimes(1);
      const infoLine = infoSpy.mock.calls[0][0] as string;
      expect(infoLine).toContain("[INFO]: Request completed");
      expect(infoLine).toContain('"userId":"user-123"');
      expect(infoLine).toContain('"tokenCount":450');
      expect(infoLine).toContain('"key":"user-123-generateWorkoutPlan-hash"');
      expect(infoLine).toContain('"latencyMs":142');

      expect(errorSpy).toHaveBeenCalledTimes(1);
      const errorLine = errorSpy.mock.calls[0][0] as string;
      expect(errorLine).toContain("[ERROR]:");
      expect(errorLine).not.toContain("pw123");
      expect(errorLine).not.toContain(FAKE_GEMINI_KEY);
      expect(errorLine).not.toContain(FAKE_JWT);
      expect(errorLine).toContain('"operation":"syncWorkouts"');
      expect(errorLine).toContain("cluster0.mongodb.net/bodyforge-ai");
    });

    it("suppresses Error.stack in direct logger.error calls outside development (F7)", () => {
      const savedNodeEnv = env.nodeEnv;
      const savedLogLevel = env.logLevel;
      const savedEnv = { ...process.env };
      env.logLevel = "info";
      const errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});

      try {
        for (const mode of ["production", "staging", "test"] as const) {
          errorSpy.mockClear();
          env.nodeEnv = mode;
          const err = new Error(`Failure with ${FAKE_GEMINI_KEY}`);
          logger.error("Controller caught error", err);
          expect(errorSpy).toHaveBeenCalledTimes(1);
          const line = errorSpy.mock.calls[0][0] as string;
          expect(line).not.toContain(FAKE_GEMINI_KEY);
          expect(line).not.toContain('"stack"');
        }

        for (const rawMode of [undefined, "invalid-env"]) {
          errorSpy.mockClear();
          jest.resetModules();
          process.env = {
            ...process.env,
            MONGO_URI: "mongodb://localhost:27017/bodyforge-test",
            JWT_SECRET: "logger_test_strong_jwt_secret_minimum_32_characters!",
            CLIENT_URL: "https://app.example.com",
            GEMINI_API_KEY: "valid_dummy_gemini_key_fixture_value_1234567890",
          };
          if (rawMode === undefined) {
            delete process.env.NODE_ENV;
          } else {
            process.env.NODE_ENV = rawMode;
          }
          jest.isolateModules(() => {
            const freshLogger = require("../logger").default;
            const err = new Error(`Isolated failure with ${FAKE_GEMINI_KEY}`);
            freshLogger.error("Controller caught error", err);
          });
          expect(errorSpy).toHaveBeenCalledTimes(1);
          const line = errorSpy.mock.calls[0][0] as string;
          expect(line).not.toContain(FAKE_GEMINI_KEY);
          expect(line).not.toContain('"stack"');
        }

        errorSpy.mockClear();
        env.nodeEnv = "development";
        const devErr = new Error(`Dev failure with ${FAKE_GEMINI_KEY}`);
        logger.error("Dev controller caught error", devErr);
        const devLine = errorSpy.mock.calls[0][0] as string;
        expect(devLine).toContain('"stack"');
        expect(devLine).not.toContain(FAKE_GEMINI_KEY);
      } finally {
        env.nodeEnv = savedNodeEnv;
        env.logLevel = savedLogLevel;
        process.env = savedEnv;
      }
    });
  });

  describe("Empty-username URIs, hostile getters/Proxies, __proto__, Headers, URLSearchParams, and AggregateError (F1, F2, F5, F6)", () => {
    it("redacts empty-username MongoDB and Redis URIs and special-character passwords while preserving non-credential URIs (F1)", () => {
      const inputs = {
        mongoSrvEmptyUser: "mongodb+srv://:pass123@cluster0.mongodb.net/db",
        redisEmptyUser: "redis://:redisPass123@redis.internal:6379/0",
        mongoLocalEmptyUser: "mongodb://:secret@localhost:27017/db",
        encodedPass: "rediss://:p%40ss%23word%21@cache.example.com:6380/1",
        safeUrl: "https://example.com:8443/api/v1/health",
      };

      const out = sanitize(inputs) as Record<string, string>;
      expect(out).toEqual({
        mongoSrvEmptyUser: "mongodb+srv://[REDACTED]@cluster0.mongodb.net/db",
        redisEmptyUser: "redis://[REDACTED]@redis.internal:6379/0",
        mongoLocalEmptyUser: "mongodb://[REDACTED]@localhost:27017/db",
        encodedPass: "rediss://[REDACTED]@cache.example.com:6380/1",
        safeUrl: "https://example.com:8443/api/v1/health",
      });
    });

    it("guards against throwing getters, Proxy traps, hostile Error properties, nested hostile causes, and AggregateError.errors (F2)", () => {
      const objWithThrowingGetter: Record<string, unknown> = { safe: "ok", password: "S1" };
      Object.defineProperty(objWithThrowingGetter, "explosive", {
        enumerable: true,
        get() {
          throw new Error("getter explosion");
        },
      });
      // Getter on a sensitive key must not even be invoked when key itself is redacted
      Object.defineProperty(objWithThrowingGetter, "apiSecret", {
        enumerable: true,
        get() {
          throw new Error("sensitive getter should not run");
        },
      });

      expect(sanitize(objWithThrowingGetter)).toEqual({
        safe: "ok",
        password: "[REDACTED]",
        explosive: "[Unreadable]",
        apiSecret: "[REDACTED]",
      });

      const ownKeysProxy = new Proxy(
        { a: 1 },
        {
          ownKeys() {
            throw new Error("ownKeys trap failure");
          },
        }
      );
      expect(sanitize({ nested: ownKeysProxy, ok: true })).toEqual({
        nested: "[Unreadable]",
        ok: true,
      });

      const getTrapProxy = new Proxy(
        { a: 1 },
        {
          get() {
            throw new Error("get trap failure");
          },
        }
      );
      // Safe descriptor reading avoids invoking the Proxy get trap unnecessarily
      expect(sanitize(getTrapProxy)).toEqual({ a: 1 });

      const descriptorTrapProxy = new Proxy(
        { a: 1 },
        {
          getOwnPropertyDescriptor() {
            throw new Error("descriptor trap failure");
          },
          get() {
            throw new Error("get trap failure");
          },
        }
      );
      expect(sanitize(descriptorTrapProxy)).toBe("[Unreadable]");

      const getterProxy = new Proxy(
        { a: 1 },
        {
          getOwnPropertyDescriptor() {
            return {
              enumerable: true,
              configurable: true,
              get() {
                throw new Error("proxy accessor failure");
              },
            };
          },
          get() {
            throw new Error("proxy accessor failure");
          },
        }
      );
      expect(sanitize(getterProxy)).toEqual({ a: "[Unreadable]" });

      const hostileErr = new Error("outer fail", { cause: ownKeysProxy }) as Error & {
        code?: string;
      };
      Object.defineProperty(hostileErr, "code", {
        enumerable: true,
        get() {
          throw new Error("code getter boom");
        },
      });
      Object.defineProperty(hostileErr, "stack", {
        enumerable: false,
        get() {
          throw new Error("stack getter boom");
        },
      });

      const sanitizedErr = sanitize(hostileErr, new WeakSet(), { includeStack: true }) as Record<string, unknown>;
      expect(sanitizedErr.name).toBe("Error");
      expect(sanitizedErr.message).toBe("outer fail");
      expect(sanitizedErr.code).toBe("[Unreadable]");
      expect(sanitizedErr.stack).toBe("[Unreadable]");
      expect(sanitizedErr.cause).toBe("[Unreadable]");

      const agg = new AggregateError(
        [new Error("err1 password=S1"), ownKeysProxy, new Error(`err2 ${FAKE_GEMINI_KEY}`)],
        "Aggregate failure"
      );
      const sanitizedAgg = sanitize(agg, new WeakSet(), { includeStack: true }) as {
        name: string;
        message: string;
        errors: Array<Record<string, unknown> | string>;
      };
      expect(sanitizedAgg.name).toBe("AggregateError");
      expect(sanitizedAgg.message).toBe("Aggregate failure");
      expect(sanitizedAgg.errors[0]).toMatchObject({
        name: "Error",
        message: "err1 password=[REDACTED]",
      });
      expect((sanitizedAgg.errors[0] as Record<string, unknown>).stack).toContain(
        "Error: err1 password=[REDACTED]"
      );
      expect((sanitizedAgg.errors[0] as Record<string, unknown>).stack).not.toContain("password=S1");
      expect(sanitizedAgg.errors[1]).toBe("[Unreadable]");
      expect(sanitizedAgg.errors[2]).toMatchObject({
        name: "Error",
        message: "err2 [REDACTED]",
      });

      // logger.error must not throw on hostile metadata
      const errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      expect(() => logger.error("Hostile log", hostileErr, getTrapProxy)).not.toThrow();
      expect(errorSpy).toHaveBeenCalledTimes(1);
    });

    it("prevents __proto__ prototype mutation while preserving safe object properties (F5)", () => {
      const payload = JSON.parse('{"__proto__":{"toString":null,"password":"Secret"},"a":"ok"}');
      const out = sanitize(payload) as Record<string, unknown>;

      expect(Object.getPrototypeOf(out)).toBe(Object.prototype);
      expect(typeof out.toString).toBe("function");
      expect(({} as Record<string, unknown>).toString).toBe(Object.prototype.toString);
      expect(out.a).toBe("ok");
      const ownProtoDesc = Object.getOwnPropertyDescriptor(out, "__proto__");
      expect(ownProtoDesc?.value).toEqual({ toString: null, password: "[REDACTED]" });
    });

    it("sanitizes Headers and URLSearchParams while preserving safe diagnostic entries (F6)", () => {
      const headers = new Headers({
        authorization: `Bearer ${FAKE_JWT}`,
        cookie: "sid=abc123; csrf=SECRET",
        "x-api-key": FAKE_GEMINI_KEY,
        "x-request-id": "req-42",
        "content-type": "application/json",
      });
      expect(sanitize(headers)).toEqual({
        authorization: "[REDACTED]",
        cookie: "[REDACTED]",
        "x-api-key": "[REDACTED]",
        "x-request-id": "req-42",
        "content-type": "application/json",
      });

      const params = new URLSearchParams(
        `password=Secret1&token=Secret2&apiKey=${FAKE_GEMINI_KEY}&page=3&tag=a&tag=b`
      );
      expect(sanitize(params)).toEqual({
        password: "[REDACTED]",
        token: "[REDACTED]",
        apiKey: "[REDACTED]",
        page: "3",
        tag: ["a", "b"],
      });

      // Safe fallback when global Headers / URLSearchParams is temporarily unavailable
      const origHeaders = globalThis.Headers;
      const origUsp = globalThis.URLSearchParams;
      try {
        (globalThis as unknown as { Headers?: typeof Headers }).Headers = undefined;
        (globalThis as unknown as { URLSearchParams?: typeof URLSearchParams }).URLSearchParams =
          undefined;
        expect(sanitize({ ok: true, password: "Secret" })).toEqual({
          ok: true,
          password: "[REDACTED]",
        });
      } finally {
        globalThis.Headers = origHeaders;
        globalThis.URLSearchParams = origUsp;
      }
    });

    it("fails safe on direct sanitize(err) across NODE_ENV values and includes stacks only in development (F7)", () => {
      const savedRawNodeEnv = process.env.NODE_ENV;
      try {
        for (const nonDev of ["production", "staging", "test", undefined, "", "qa-sandbox"]) {
          if (nonDev === undefined) {
            delete process.env.NODE_ENV;
          } else {
            process.env.NODE_ENV = nonDev;
          }
          const err = new Error(`Direct failure with ${FAKE_GEMINI_KEY}`);
          const sanitized = sanitize(err) as Record<string, unknown>;
          expect(sanitized.message).toBe("Direct failure with [REDACTED]");
          expect(sanitized.stack).toBeUndefined();
        }

        process.env.NODE_ENV = "development";
        const devErr = new Error(`Dev failure with ${FAKE_GEMINI_KEY}`);
        const devSanitized = sanitize(devErr) as Record<string, unknown>;
        expect(typeof devSanitized.stack).toBe("string");
        expect(devSanitized.stack).toContain("Dev failure with [REDACTED]");
        expect(devSanitized.stack).not.toContain(FAKE_GEMINI_KEY);
      } finally {
        if (savedRawNodeEnv === undefined) {
          delete process.env.NODE_ENV;
        } else {
          process.env.NODE_ENV = savedRawNodeEnv;
        }
      }
    });

    it("redacts URI credentials containing special characters while safely preserving ambiguous/non-credential URLs", () => {
      expect(sanitize("mongodb+srv://user:p&ss123@cluster0.mongodb.net/db")).toBe(
        "mongodb+srv://[REDACTED]@cluster0.mongodb.net/db"
      );
      expect(sanitize("redis://:p;ss%26word!@redis.internal:6379/0")).toBe(
        "redis://[REDACTED]@redis.internal:6379/0"
      );
      expect(sanitize("postgres://admin:p(ss)123@db.internal:5432/app")).toBe(
        "postgres://[REDACTED]@db.internal:5432/app"
      );
      expect(sanitize("mongodb://user:p@ss&word@cluster0.mongodb.net/db")).toBe(
        "mongodb://[REDACTED]@cluster0.mongodb.net/db"
      );

      for (const safeUrl of [
        "https://example.com:8443/api/v1/health",
        "https://example.com:8443/users/@alice",
        "https://example.com:8443?email=bob@test.com",
        "https://example.com:8443&email=bob@test.com",
        "(https://example.com:8443)bob@test.com",
      ]) {
        expect(sanitize(safeUrl)).toBe(safeUrl);
        expect(sanitize(sanitize(safeUrl))).toBe(safeUrl);
      }
    });

    it("redacts standalone Bearer tokens with colons while preserving ordinary prose", () => {
      expect(sanitize("Bearer tok:123:xyz")).toBe("Bearer [REDACTED]");
      expect(sanitize("Failed call with Bearer svc:acct-1:key99 at step 2")).toBe(
        "Failed call with Bearer [REDACTED] at step 2"
      );
      expect(sanitize("Authorization: Bearer tok:123:xyz")).toBe(
        "Authorization: Bearer [REDACTED]"
      );
      expect(sanitize("Authorization: Bearer [REDACTED]")).toBe(
        "Authorization: Bearer [REDACTED]"
      );

      for (const prose of [
        "Missing bearer header in request",
        "Bearer header: missing from request",
        "Bearer auth scheme required",
        "The bearer must authenticate before continuing",
      ]) {
        expect(sanitize(prose)).toBe(prose);
      }
    });

    it("retains an allowlisted sanitized subset of Axios-style error.response and omits nested transport config", () => {
      const upstreamErr = new Error("Upstream API failed") as Error & {
        response?: Record<string, unknown>;
      };
      upstreamErr.response = {
        status: 502,
        statusText: `Bad Gateway ${FAKE_GEMINI_KEY}`,
        headers: {
          "set-cookie": ["session=COOKIE_SECRET; Path=/; HttpOnly"],
          authorization: `Bearer ${FAKE_JWT}`,
          "x-api-key": FAKE_GEMINI_KEY,
          "x-request-id": "upstream-req-42",
        },
        config: {
          headers: { "x-goog-api-key": FAKE_GEMINI_KEY },
          data: { password: "SECRET_REQ_PASSWORD" },
        },
        request: { sensitiveSocket: true },
        internalTransportState: { secretBlob: "SHOULD_NOT_APPEAR" },
        data: {
          detail: "rate_limited",
          token: "RESPONSE_TOKEN_SECRET",
          nested: {
            cloudinaryApiSecret: "CLOUD_SECRET_VAL",
            retryAfterSec: 15,
          },
        },
      };

      const sanitized = sanitize(upstreamErr) as Record<string, any>;
      const serialized = JSON.stringify(sanitized);

      expect(serialized).not.toContain("COOKIE_SECRET");
      expect(serialized).not.toContain(FAKE_JWT);
      expect(serialized).not.toContain(FAKE_GEMINI_KEY);
      expect(serialized).not.toContain("SECRET_REQ_PASSWORD");
      expect(serialized).not.toContain("sensitiveSocket");
      expect(serialized).not.toContain("SHOULD_NOT_APPEAR");
      expect(serialized).not.toContain("RESPONSE_TOKEN_SECRET");
      expect(serialized).not.toContain("CLOUD_SECRET_VAL");

      expect(sanitized.response).toEqual({
        status: 502,
        statusText: "Bad Gateway [REDACTED]",
        headers: {
          "set-cookie": "[REDACTED]",
          authorization: "[REDACTED]",
          "x-api-key": "[REDACTED]",
          "x-request-id": "upstream-req-42",
        },
        data: {
          detail: "rate_limited",
          token: "[REDACTED]",
          nested: {
            cloudinaryApiSecret: "[REDACTED]",
            retryAfterSec: 15,
          },
        },
      });
    });
  });
});
