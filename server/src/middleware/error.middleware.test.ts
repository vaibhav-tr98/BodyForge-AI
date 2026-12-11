import { Request, Response, NextFunction } from "express";
import { errorMiddleware } from "./error.middleware";
import { MongoServerError } from "mongodb";
import { Error as MongooseError } from "mongoose";
import { AppError } from "../errors/AppError";
import { ZodError, ZodIssue } from "zod";
import { env } from "../config/env";
import logger from "../utils/logger";

jest.mock("../utils/logger", () => ({
  debug: jest.fn(),
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
}));

describe("Error Middleware", () => {
  let mockRequest: Partial<Request>;
  let mockResponse: Partial<Response>;
  let nextFunction: NextFunction = jest.fn();
  const originalNodeEnv = env.nodeEnv;

  beforeEach(() => {
    jest.clearAllMocks();
    mockRequest = {};
    mockResponse = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn(),
      headersSent: false,
    };
  });

  afterEach(() => {
    env.nodeEnv = originalNodeEnv;
  });

  it("handles MongoServerError code 11000 and returns 409", () => {
    const error = new MongoServerError({ message: "E11000 duplicate key error" });
    error.code = 11000;

    errorMiddleware(error, mockRequest as Request, mockResponse as Response, nextFunction);

    expect(mockResponse.status).toHaveBeenCalledWith(409);
    expect(mockResponse.json).toHaveBeenCalledWith({
      success: false,
      message: "Resource already exists",
    });
  });

  it("handles Mongoose CastError and returns 400", () => {
    const error = new MongooseError.CastError("ObjectId", "invalid_id", "path");

    errorMiddleware(error, mockRequest as Request, mockResponse as Response, nextFunction);

    expect(mockResponse.status).toHaveBeenCalledWith(400);
    expect(mockResponse.json).toHaveBeenCalledWith({
      success: false,
      message: "Invalid resource identifier",
    });
  });

  it("leaves AppError behavior unchanged", () => {
    const error = new AppError("Custom error", 403);

    errorMiddleware(error, mockRequest as Request, mockResponse as Response, nextFunction);

    expect(mockResponse.status).toHaveBeenCalledWith(403);
    expect(mockResponse.json).toHaveBeenCalledWith({
      success: false,
      message: "Custom error",
    });
  });

  it("leaves ZodError behavior unchanged", () => {
    const issues: ZodIssue[] = [
      {
        code: "custom",
        path: ["field"],
        message: "Invalid field",
      },
    ];
    const error = new ZodError(issues);

    errorMiddleware(error, mockRequest as Request, mockResponse as Response, nextFunction);

    expect(mockResponse.status).toHaveBeenCalledWith(400);
    expect(mockResponse.json).toHaveBeenCalledWith({
      success: false,
      message: "Invalid field",
      errors: [{ field: "field", message: "Invalid field" }],
    });
  });

  it("leaves unknown error as 500 and does not expose stack trace", () => {
    const error = new Error("Super secret database failure at line 42");

    errorMiddleware(error, mockRequest as Request, mockResponse as Response, nextFunction);

    expect(mockResponse.status).toHaveBeenCalledWith(500);
    expect(mockResponse.json).toHaveBeenCalledWith({
      success: false,
      message: "Internal server error",
    });
  });

  it("never logs raw request headers, body, or error transport config, and omits stack in production", () => {
    env.nodeEnv = "production";

    const fakeJwt =
      "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpZCI6InUxIn0.signatureTest123";
    const fakeGemini = "AIzaSyDummyTestGeminiKey1234567890abcdef";
    const mongoUri = "mongodb+srv://prodAdmin:TopSecret99@cluster0.mongodb.net/bodyforge-ai";

    const cause = new Error(`Nested cause with ${fakeGemini}`);
    const error: any = new Error(`Failed DB operation on ${mongoUri}`, { cause });
    error.code = "ECONNRESET";
    error.statusCode = 502;
    error.headers = { authorization: `Bearer ${fakeJwt}` };
    error.config = { headers: { "x-goog-api-key": fakeGemini } };
    error.request = { rawSocket: "should-never-be-logged" };
    error.response = { data: { cloudinaryApiSecret: "cloudSecretValue" } };

    mockRequest = {
      method: "POST",
      baseUrl: "/api/nutrition",
      path: "/analyze-meal-image",
      headers: {
        authorization: `Bearer ${fakeJwt}`,
        cookie: "session=secret-cookie",
      },
      body: {
        password: "userSecretPassword",
      },
    };

    errorMiddleware(error, mockRequest as Request, mockResponse as Response, nextFunction);

    expect(mockResponse.status).toHaveBeenCalledWith(500);
    expect(mockResponse.json).toHaveBeenCalledWith({
      success: false,
      message: "Internal server error",
    });

    expect(logger.error).toHaveBeenCalledTimes(1);
    const [logMsg, loggedMeta] = (logger.error as jest.Mock).mock.calls[0];
    expect(logMsg).toBe("Unexpected application error");
    expect(loggedMeta).toEqual({
      name: "Error",
      message: "Failed DB operation on mongodb+srv://[REDACTED]@cluster0.mongodb.net/bodyforge-ai",
      code: "ECONNRESET",
      statusCode: 502,
      method: "POST",
      path: "/api/nutrition/analyze-meal-image",
      cause: {
        name: "Error",
        message: "Nested cause with [REDACTED]",
      },
    });
    expect(loggedMeta.stack).toBeUndefined();

    const serializedLog = JSON.stringify(loggedMeta);
    expect(serializedLog).not.toContain(fakeJwt);
    expect(serializedLog).not.toContain(fakeGemini);
    expect(serializedLog).not.toContain("TopSecret99");
    expect(serializedLog).not.toContain("prodAdmin");
    expect(serializedLog).not.toContain("secret-cookie");
    expect(serializedLog).not.toContain("userSecretPassword");
    expect(serializedLog).not.toContain("cloudSecretValue");
    expect(serializedLog).not.toContain("should-never-be-logged");
  });

  it("preserves sanitized stack trace in development without exposing secrets", () => {
    env.nodeEnv = "development";

    const fakeGemini = "AIzaSyDummyTestGeminiKey1234567890abcdef";
    const error = new Error(`Gemini error using key ${fakeGemini}`);
    mockRequest = {
      method: "GET",
      baseUrl: "/api/analytics",
      path: "/readiness-analysis",
    };

    errorMiddleware(error, mockRequest as Request, mockResponse as Response, nextFunction);

    expect(mockResponse.status).toHaveBeenCalledWith(500);
    const [, loggedMeta] = (logger.error as jest.Mock).mock.calls[0];
    expect(loggedMeta.name).toBe("Error");
    expect(loggedMeta.message).toBe("Gemini error using key [REDACTED]");
    expect(loggedMeta.method).toBe("GET");
    expect(loggedMeta.path).toBe("/api/analytics/readiness-analysis");
    expect(typeof loggedMeta.stack).toBe("string");
    expect(loggedMeta.stack).not.toContain(fakeGemini);
    expect(loggedMeta.stack).toContain("[REDACTED]");
  });

  it("sanitizes ZodError messages before warning log", () => {
    const fakeJwt =
      "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpZCI6InUxIn0.signatureTest123";
    const error = new ZodError([
      {
        code: "custom",
        path: ["token"],
        message: `Rejected bearer Bearer ${fakeJwt}`,
      },
    ]);

    errorMiddleware(error, mockRequest as Request, mockResponse as Response, nextFunction);

    expect(logger.warn).toHaveBeenCalledTimes(1);
    const [warnMsg, warnMeta] = (logger.warn as jest.Mock).mock.calls[0];
    expect(warnMsg).toBe("Validation error: Rejected bearer Bearer [REDACTED]");
    expect(JSON.stringify(warnMeta)).not.toContain(fakeJwt);
  });

  it("still sends safe 500 response when Error has hostile throwing getters or Proxy cause (F2)", () => {
    env.nodeEnv = "development";
    const hostileCause = new Proxy(
      { name: "BoomCause", message: "SecretCause" },
      {
        getOwnPropertyDescriptor() {
          throw new Error("cause descriptor proxy boom");
        },
        get() {
          throw new Error("cause proxy boom");
        },
      }
    );
    const hostileError = new Error("Database timeout", { cause: hostileCause }) as Error & {
      code?: string;
    };
    Object.defineProperty(hostileError, "code", {
      enumerable: true,
      get() {
        throw new Error("code getter boom");
      },
    });

    errorMiddleware(hostileError, mockRequest as Request, mockResponse as Response, nextFunction);

    expect(mockResponse.status).toHaveBeenCalledWith(500);
    expect(mockResponse.json).toHaveBeenCalledWith({
      success: false,
      message: "Internal server error",
    });
    expect(logger.error).toHaveBeenCalledTimes(1);
    const [, loggedMeta] = (logger.error as jest.Mock).mock.calls[0];
    expect(loggedMeta.name).toBe("Error");
    expect(loggedMeta.message).toBe("Database timeout");
    expect(loggedMeta.code).toBe("[Unreadable]");
    expect(loggedMeta.cause).toEqual({
      name: "[Unreadable]",
      message: "[Unreadable]",
    });
  });

  it("includes error stack only when nodeEnv is explicitly development (F7)", () => {
    for (const nodeEnvVal of ["production", "staging", "test"] as const) {
      jest.clearAllMocks();
      env.nodeEnv = nodeEnvVal;
      const err = new Error(`Failure in ${nodeEnvVal}`);
      errorMiddleware(err, mockRequest as Request, mockResponse as Response, nextFunction);

      expect(mockResponse.status).toHaveBeenCalledWith(500);
      const [, loggedMeta] = (logger.error as jest.Mock).mock.calls[0];
      expect(loggedMeta.stack).toBeUndefined();
    }

    jest.clearAllMocks();
    env.nodeEnv = "development";
    const devErr = new Error("Failure in development");
    errorMiddleware(devErr, mockRequest as Request, mockResponse as Response, nextFunction);
    const [, devMeta] = (logger.error as jest.Mock).mock.calls[0];
    expect(typeof devMeta.stack).toBe("string");
  });

  it("integrates errorMiddleware with the real logger without exposing stacks in production/staging/unset NODE_ENV (F7)", () => {
    const errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    const savedEnv = { ...process.env };

    try {
      for (const rawEnv of ["production", "staging", "test", undefined, "invalid-env"]) {
        errorSpy.mockClear();
        jest.resetModules();
        process.env = {
          ...savedEnv,
          MONGO_URI: "mongodb://localhost:27017/bodyforge-test",
          JWT_SECRET: "integration_test_strong_jwt_secret_minimum_32_chars!",
          CLIENT_URL: "https://app.example.com",
          GEMINI_API_KEY: "valid_dummy_gemini_key_fixture_value_1234567890",
        };
        if (rawEnv === undefined) {
          delete process.env.NODE_ENV;
        } else {
          process.env.NODE_ENV = rawEnv;
        }

        jest.isolateModules(() => {
          jest.unmock("../utils/logger");
          const { errorMiddleware: realErrorMiddleware } = require("./error.middleware");
          const res = {
            status: jest.fn().mockReturnThis(),
            json: jest.fn(),
            headersSent: false,
          } as unknown as Response;

          const err = new Error("Upstream redis://:redisSecret@cache.internal:6379/0 failed");
          realErrorMiddleware(err, { method: "GET", baseUrl: "/api", path: "/test" } as Request, res, jest.fn());

          expect(res.status).toHaveBeenCalledWith(500);
          expect(errorSpy).toHaveBeenCalledTimes(1);
          const logOutput = errorSpy.mock.calls[0][0] as string;
          expect(logOutput).not.toContain("redisSecret");
          expect(logOutput).not.toContain('"stack"');
        });
      }
    } finally {
      process.env = savedEnv;
      errorSpy.mockRestore();
    }
  });

  it("handles 499 disconnects internally and never writes to a closed response", () => {
    const endMock = jest.fn();
    mockResponse.end = endMock;

    errorMiddleware(
      new AppError("Client cancelled", 499),
      mockRequest as Request,
      mockResponse as Response,
      nextFunction
    );
    expect(mockResponse.status).not.toHaveBeenCalled();
    expect(mockResponse.json).not.toHaveBeenCalled();
    expect(endMock).toHaveBeenCalledTimes(1);

    jest.clearAllMocks();
    (mockResponse as any).writableEnded = true;
    errorMiddleware(
      new Error("Late upstream failure"),
      mockRequest as Request,
      mockResponse as Response,
      nextFunction
    );
    expect(mockResponse.status).not.toHaveBeenCalled();
    expect(mockResponse.json).not.toHaveBeenCalled();
  });
});
