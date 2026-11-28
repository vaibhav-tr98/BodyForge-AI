import { Request, Response } from "express";
import { EventEmitter } from "events";
import { UploadConcurrencyLimiter } from "../uploadConcurrency.middleware";

describe("Upload Concurrency Limiter Middleware (M4.2.2.2 Hardened)", () => {
  let limiter: UploadConcurrencyLimiter;

  const createMockReqRes = () => {
    const req = {
      ip: "127.0.0.1",
      authenticatedUserId: "user_test_123",
    } as unknown as Request;

    const emitter = new EventEmitter();
    const res = Object.assign(emitter, {
      statusCode: 200,
      headers: {} as Record<string, string>,
      writableEnded: false,
      setHeader(name: string, value: string) {
        this.headers[name] = value;
      },
      status(code: number) {
        this.statusCode = code;
        return this;
      },
      json: jest.fn(function (this: any, data: any) {
        this.body = data;
        this.writableEnded = true;
        this.emit("finish");
        return this;
      }),
    }) as unknown as Response & EventEmitter & { body?: any; headers: Record<string, string> };

    const next = jest.fn();

    return { req, res, next };
  };

  beforeEach(() => {
    // Instantiate limiter with max 2 concurrent requests
    limiter = new UploadConcurrencyLimiter(2);
  });

  it("should permit requests when below the concurrency limit", () => {
    const { req, res, next } = createMockReqRes();

    limiter.middleware(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(limiter.getActiveCount()).toBe(1);
  });

  it("should permit up to maxConcurrent active requests", () => {
    const req1 = createMockReqRes();
    const req2 = createMockReqRes();

    limiter.middleware(req1.req, req1.res, req1.next);
    limiter.middleware(req2.req, req2.res, req2.next);

    expect(req1.next).toHaveBeenCalledTimes(1);
    expect(req2.next).toHaveBeenCalledTimes(1);
    expect(limiter.getActiveCount()).toBe(2);
  });

  it("should reject requests exceeding concurrency ceiling with HTTP 429 and Retry-After", () => {
    const req1 = createMockReqRes();
    const req2 = createMockReqRes();
    const req3 = createMockReqRes();

    limiter.middleware(req1.req, req1.res, req1.next);
    limiter.middleware(req2.req, req2.res, req2.next);
    limiter.middleware(req3.req, req3.res, req3.next);

    expect(req1.next).toHaveBeenCalledTimes(1);
    expect(req2.next).toHaveBeenCalledTimes(1);
    // 3rd request should be blocked immediately before reaching Multer
    expect(req3.next).not.toHaveBeenCalled();
    expect(req3.res.statusCode).toBe(429);
    expect(req3.res.headers["Retry-After"]).toBe("2");
    expect(req3.res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        message: expect.stringContaining("maximum number of concurrent image uploads"),
      })
    );
  });

  it("should release the permit upon normal response finish", () => {
    const req1 = createMockReqRes();

    limiter.middleware(req1.req, req1.res, req1.next);
    expect(limiter.getActiveCount()).toBe(1);

    // Simulate response ending normally
    req1.res.emit("finish");

    expect(limiter.getActiveCount()).toBe(0);

    // New request should now be permitted
    const req2 = createMockReqRes();
    limiter.middleware(req2.req, req2.res, req2.next);
    expect(req2.next).toHaveBeenCalledTimes(1);
    expect(limiter.getActiveCount()).toBe(1);
  });

  it("should release permit and mark request aborted when client disconnects prematurely", () => {
    const req1 = createMockReqRes();

    limiter.middleware(req1.req, req1.res, req1.next);
    expect(limiter.getActiveCount()).toBe(1);

    // Simulate premature client TCP close before response ends
    (req1.res as any).writableEnded = false;
    req1.res.emit("close");

    expect((req1.req as any).isAborted).toBe(true);
    expect(limiter.getActiveCount()).toBe(0);
  });

  it("should prevent double-release when both finish and close fire", () => {
    const req1 = createMockReqRes();

    limiter.middleware(req1.req, req1.res, req1.next);
    expect(limiter.getActiveCount()).toBe(1);

    req1.res.emit("finish");
    req1.res.emit("close");

    expect(limiter.getActiveCount()).toBe(0);
  });
});
