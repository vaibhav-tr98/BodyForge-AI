import http from "http";
import type { AddressInfo } from "net";
import mongoose from "mongoose";
import logger from "../utils/logger";
import {
  DEFAULT_BIND_HOST,
  SHUTDOWN_TIMEOUT_MS,
  formatBoundAddress,
  startServer,
  type ServerHandle,
} from "../server";

const HTTP_GET_TIMEOUT_MS = 5_000;

function httpGet(url: string): Promise<{ statusCode: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.get(url, { agent: false, timeout: HTTP_GET_TIMEOUT_MS }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("end", () => {
        resolve({
          statusCode: res.statusCode ?? 0,
          body: Buffer.concat(chunks).toString("utf8"),
        });
      });
      res.on("error", reject);
    });
    req.on("timeout", () => {
      req.destroy(new Error(`HTTP GET timed out after ${HTTP_GET_TIMEOUT_MS}ms: ${url}`));
    });
    req.on("error", reject);
  });
}

describe("server HTTP listener hardening", () => {
  const handles: ServerHandle[] = [];

  afterEach(async () => {
    jest.restoreAllMocks();
    while (handles.length > 0) {
      const handle = handles.pop()!;
      handle.detachListeners();
      if (handle.server.listening) {
        await new Promise<void>((resolve) => handle.server.close(() => resolve()));
      }
    }
  });

  it("formats IPv4, IPv6, string, and null addresses accurately", () => {
    expect(
      formatBoundAddress({ address: "0.0.0.0", family: "IPv4", port: 10000 }, "0.0.0.0", 5000)
    ).toBe("0.0.0.0:10000");
    expect(
      formatBoundAddress({ address: "::", family: "IPv6", port: 10000 }, "0.0.0.0", 5000)
    ).toBe("[::]:10000");
    expect(formatBoundAddress("/tmp/app.sock", "0.0.0.0", 5000)).toBe("/tmp/app.sock");
    expect(formatBoundAddress(null, "0.0.0.0", 5000)).toBe("0.0.0.0:5000");
  });

  it("binds explicitly to 0.0.0.0, logs actual server.address(), and serves GET /health over a real socket", async () => {
    const infoSpy = jest.spyOn(logger, "info").mockImplementation(() => undefined);
    const exitSpy = jest.fn();

    const handle = await startServer({
      port: 0,
      connect: jest.fn(async () => undefined),
      exit: exitSpy,
      registerSignals: false,
    });
    handles.push(handle);

    const addr = handle.server.address() as AddressInfo;
    expect(DEFAULT_BIND_HOST).toBe("0.0.0.0");
    expect(addr).not.toBeNull();
    expect(addr.address).toBe("0.0.0.0");
    expect(addr.family).toBe("IPv4");
    expect(addr.port).toBeGreaterThan(0);

    expect(infoSpy).toHaveBeenCalledWith(`Server listening on 0.0.0.0:${addr.port}`);
    expect(
      infoSpy.mock.calls.some(([msg]) => typeof msg === "string" && msg.includes("localhost"))
    ).toBe(false);

    const res = await httpGet(`http://127.0.0.1:${addr.port}/health`);
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body)).toEqual({ success: true, status: "ok" });
    expect(exitSpy).not.toHaveBeenCalled();
  });

  it("logs structured fatal server error metadata and exits non-zero on EADDRINUSE", async () => {
    const errorSpy = jest.spyOn(logger, "error").mockImplementation(() => undefined);
    jest.spyOn(logger, "info").mockImplementation(() => undefined);
    const firstExit = jest.fn();
    const secondExit = jest.fn();

    const first = await startServer({
      port: 0,
      connect: jest.fn(async () => undefined),
      exit: firstExit,
      registerSignals: false,
    });
    handles.push(first);
    const busyPort = (first.server.address() as AddressInfo).port;

    await expect(
      startServer({
        port: busyPort,
        connect: jest.fn(async () => undefined),
        exit: secondExit,
        registerSignals: false,
      })
    ).rejects.toMatchObject({ code: "EADDRINUSE" });

    expect(errorSpy).toHaveBeenCalledWith(
      "HTTP server error:",
      expect.objectContaining({ code: "EADDRINUSE" }),
      expect.objectContaining({
        code: "EADDRINUSE",
        host: "0.0.0.0",
        port: busyPort,
      })
    );
    expect(secondExit).toHaveBeenCalledTimes(1);
    expect(secondExit).toHaveBeenCalledWith(1);
    expect(firstExit).not.toHaveBeenCalled();
  });

  it("executes graceful shutdown idempotently across duplicate signals and cleans up MongoDB listeners", async () => {
    const infoSpy = jest.spyOn(logger, "info").mockImplementation(() => undefined);
    const warnSpy = jest.spyOn(logger, "warn").mockImplementation(() => undefined);
    const errorSpy = jest.spyOn(logger, "error").mockImplementation(() => undefined);
    const exitSpy = jest.fn();
    const closeDbSpy = jest
      .spyOn(mongoose.connection, "close")
      .mockResolvedValue(undefined as never);

    const beforeDisconnected = mongoose.connection.listenerCount("disconnected");
    const beforeError = mongoose.connection.listenerCount("error");

    const handle = await startServer({
      port: 0,
      connect: jest.fn(async () => undefined),
      exit: exitSpy,
      registerSignals: false,
    });
    handles.push(handle);

    const closeServerSpy = jest.spyOn(handle.server, "close");

    expect(mongoose.connection.listenerCount("disconnected")).toBe(beforeDisconnected + 1);
    expect(mongoose.connection.listenerCount("error")).toBe(beforeError + 1);

    // Runtime disconnect and error emit structured logs before shutdown.
    mongoose.connection.emit("disconnected");
    expect(warnSpy).toHaveBeenCalledWith("MongoDB disconnected.");
    mongoose.connection.emit("error", new Error("Simulated runtime DB error"));
    expect(errorSpy).toHaveBeenCalledWith(
      "MongoDB connection error:",
      expect.objectContaining({ message: "Simulated runtime DB error" })
    );

    warnSpy.mockClear();

    // Concurrent duplicate shutdown calls only close HTTP server & MongoDB once and exit(0) once.
    await Promise.all([handle.shutdown("SIGTERM"), handle.shutdown("SIGINT")]);

    expect(closeServerSpy).toHaveBeenCalledTimes(1);
    expect(closeDbSpy).toHaveBeenCalledTimes(1);
    expect(exitSpy).toHaveBeenCalledTimes(1);
    expect(exitSpy).toHaveBeenCalledWith(0);
    expect(infoSpy).toHaveBeenCalledWith(
      "Received SIGINT while shutdown is already in progress; ignoring duplicate signal."
    );

    // Disconnected emitted during graceful shutdown should not log a warning.
    mongoose.connection.emit("disconnected");
    expect(warnSpy).not.toHaveBeenCalled();

    // Detaching removes MongoDB lifecycle listeners cleanly.
    handle.detachListeners();
    expect(mongoose.connection.listenerCount("disconnected")).toBe(beforeDisconnected);
    expect(mongoose.connection.listenerCount("error")).toBe(beforeError);
  });

  it("keeps the shutdown timeout active and ref'd across MongoDB close and clears it in finally", async () => {
    jest.spyOn(logger, "info").mockImplementation(() => undefined);
    const exitSpy = jest.fn();
    let resolveDbClose: (() => void) | undefined;
    jest.spyOn(mongoose.connection, "close").mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveDbClose = resolve;
        }) as unknown as ReturnType<typeof mongoose.connection.close>
    );

    const realSetTimeout = global.setTimeout;
    const realClearTimeout = global.clearTimeout;
    const unrefSpy = jest.fn();
    let shutdownTimer: ReturnType<typeof setTimeout> | undefined;

    const wrappedSetTimeout = Object.assign(
      (fn: (...args: unknown[]) => void, ms?: number, ...args: unknown[]) => {
        const timer = realSetTimeout(fn, ms, ...args);
        if (ms === SHUTDOWN_TIMEOUT_MS) {
          shutdownTimer = timer;
          const origUnref = timer.unref.bind(timer);
          timer.unref = () => {
            unrefSpy();
            return origUnref();
          };
        }
        return timer;
      },
      realSetTimeout
    );
    jest.spyOn(global, "setTimeout").mockImplementation(wrappedSetTimeout as typeof setTimeout);
    const clearTimeoutSpy = jest
      .spyOn(global, "clearTimeout")
      .mockImplementation((id) => realClearTimeout(id));

    const handle = await startServer({
      port: 0,
      connect: jest.fn(async () => undefined),
      exit: exitSpy,
      registerSignals: false,
    });
    handles.push(handle);

    const shutdownPromise = handle.shutdown("SIGTERM");
    // Wait until HTTP server has closed and shutdown is awaiting mongoose.connection.close().
    await new Promise<void>((resolve) => realSetTimeout(resolve, 25));

    expect(shutdownTimer).toBeDefined();
    expect(unrefSpy).not.toHaveBeenCalled();
    expect(clearTimeoutSpy).not.toHaveBeenCalledWith(shutdownTimer);
    expect(exitSpy).not.toHaveBeenCalled();

    expect(resolveDbClose).toBeDefined();
    resolveDbClose!();
    await shutdownPromise;

    expect(clearTimeoutSpy).toHaveBeenCalledWith(shutdownTimer);
    expect(exitSpy).toHaveBeenCalledTimes(1);
    expect(exitSpy).toHaveBeenCalledWith(0);
  });

  it("cleans up HTTP, MongoDB, and signal listeners when server.listen throws synchronously", async () => {
    const errorSpy = jest.spyOn(logger, "error").mockImplementation(() => undefined);
    const exitSpy = jest.fn();
    const realCreateServer = http.createServer.bind(http);
    let createdServer: http.Server | undefined;
    jest.spyOn(http, "createServer").mockImplementation(((...args: unknown[]) => {
      createdServer = realCreateServer(...(args as [http.RequestListener]));
      return createdServer;
    }) as typeof http.createServer);

    const beforeDisconnected = mongoose.connection.listenerCount("disconnected");
    const beforeError = mongoose.connection.listenerCount("error");
    const beforeSigInt = process.listenerCount("SIGINT");
    const beforeSigTerm = process.listenerCount("SIGTERM");

    await expect(
      startServer({
        port: -1,
        connect: jest.fn(async () => undefined),
        exit: exitSpy,
        registerSignals: true,
      })
    ).rejects.toMatchObject({ name: "RangeError", code: "ERR_SOCKET_BAD_PORT" });

    expect(createdServer).toBeDefined();
    expect(createdServer!.listenerCount("error")).toBe(0);
    expect(mongoose.connection.listenerCount("disconnected")).toBe(beforeDisconnected);
    expect(mongoose.connection.listenerCount("error")).toBe(beforeError);
    expect(process.listenerCount("SIGINT")).toBe(beforeSigInt);
    expect(process.listenerCount("SIGTERM")).toBe(beforeSigTerm);
    expect(errorSpy).toHaveBeenCalledWith(
      "Failed to start server:",
      expect.objectContaining({ name: "RangeError", code: "ERR_SOCKET_BAD_PORT" })
    );
    expect(exitSpy).toHaveBeenCalledTimes(1);
    expect(exitSpy).toHaveBeenCalledWith(1);
  });

  it("exits with code 1 when MongoDB close rejects during shutdown", async () => {
    jest.spyOn(logger, "info").mockImplementation(() => undefined);
    const errorSpy = jest.spyOn(logger, "error").mockImplementation(() => undefined);
    const exitSpy = jest.fn();
    const dbError = new Error("MongoDB close failed");
    jest.spyOn(mongoose.connection, "close").mockRejectedValue(dbError);

    const handle = await startServer({
      port: 0,
      connect: jest.fn(async () => undefined),
      exit: exitSpy,
      registerSignals: false,
    });
    handles.push(handle);

    await handle.shutdown("SIGTERM");

    expect(errorSpy).toHaveBeenCalledWith("Error closing MongoDB connection:", dbError);
    expect(exitSpy).toHaveBeenCalledTimes(1);
    expect(exitSpy).toHaveBeenCalledWith(1);
  });

  it("logs HTTP close error, still closes MongoDB, and exits with code 1", async () => {
    jest.spyOn(logger, "info").mockImplementation(() => undefined);
    const errorSpy = jest.spyOn(logger, "error").mockImplementation(() => undefined);
    const exitSpy = jest.fn();
    const closeDbSpy = jest
      .spyOn(mongoose.connection, "close")
      .mockResolvedValue(undefined as never);

    const handle = await startServer({
      port: 0,
      connect: jest.fn(async () => undefined),
      exit: exitSpy,
      registerSignals: false,
    });
    handles.push(handle);

    const origClose = handle.server.close.bind(handle.server);
    const closeError = new Error("HTTP close failed");
    jest.spyOn(handle.server, "close").mockImplementation(((cb?: (err?: Error) => void) => {
      return origClose(() => {
        cb?.(closeError);
      });
    }) as typeof handle.server.close);

    await handle.shutdown("SIGTERM");

    expect(errorSpy).toHaveBeenCalledWith("Error closing HTTP server:", closeError);
    expect(closeDbSpy).toHaveBeenCalledTimes(1);
    expect(exitSpy).toHaveBeenCalledTimes(1);
    expect(exitSpy).toHaveBeenCalledWith(1);
  });

  it("forces exit once on shutdown timeout even if close callback completes later", async () => {
    jest.spyOn(logger, "info").mockImplementation(() => undefined);
    const errorSpy = jest.spyOn(logger, "error").mockImplementation(() => undefined);
    let resolveExited: (() => void) | undefined;
    const exitedPromise = new Promise<void>((resolve) => {
      resolveExited = resolve;
    });
    const exitSpy = jest.fn(() => {
      resolveExited?.();
    });
    const closeDbSpy = jest
      .spyOn(mongoose.connection, "close")
      .mockResolvedValue(undefined as never);

    const handle = await startServer({
      port: 0,
      connect: jest.fn(async () => undefined),
      exit: exitSpy,
      registerSignals: false,
      shutdownTimeoutMs: 25,
    });
    handles.push(handle);

    const origClose = handle.server.close.bind(handle.server);
    let finishClose: (() => void) | undefined;
    jest.spyOn(handle.server, "close").mockImplementation(((cb?: (err?: Error) => void) => {
      finishClose = () => {
        origClose(() => cb?.());
      };
      return handle.server;
    }) as typeof handle.server.close);

    const shutdownPromise = handle.shutdown("SIGTERM");
    await exitedPromise;

    expect(errorSpy).toHaveBeenCalledWith(
      "Could not close connections in time, forcefully shutting down"
    );
    expect(exitSpy).toHaveBeenCalledTimes(1);
    expect(exitSpy).toHaveBeenCalledWith(1);

    // Late close completion must not trigger a second exit call.
    expect(finishClose).toBeDefined();
    finishClose!();
    await shutdownPromise;

    expect(closeDbSpy).toHaveBeenCalledTimes(1);
    expect(exitSpy).toHaveBeenCalledTimes(1);
    expect(exitSpy).toHaveBeenCalledWith(1);
  });

  it("calls exit only once when a runtime server error races with shutdown", async () => {
    jest.spyOn(logger, "info").mockImplementation(() => undefined);
    jest.spyOn(logger, "error").mockImplementation(() => undefined);
    const exitSpy = jest.fn();
    jest.spyOn(mongoose.connection, "close").mockResolvedValue(undefined as never);

    const handle = await startServer({
      port: 0,
      connect: jest.fn(async () => undefined),
      exit: exitSpy,
      registerSignals: false,
    });
    handles.push(handle);

    handle.server.emit("error", new Error("Simulated fatal runtime error"));
    await handle.shutdown("SIGTERM");

    expect(exitSpy).toHaveBeenCalledTimes(1);
    expect(exitSpy).toHaveBeenCalledWith(1);
  });

  it("registers and detaches SIGINT and SIGTERM listeners when registerSignals is true", async () => {
    jest.spyOn(logger, "info").mockImplementation(() => undefined);
    const exitSpy = jest.fn();

    const beforeSigInt = process.listenerCount("SIGINT");
    const beforeSigTerm = process.listenerCount("SIGTERM");

    const handle = await startServer({
      port: 0,
      connect: jest.fn(async () => undefined),
      exit: exitSpy,
      registerSignals: true,
    });
    handles.push(handle);

    expect(process.listenerCount("SIGINT")).toBe(beforeSigInt + 1);
    expect(process.listenerCount("SIGTERM")).toBe(beforeSigTerm + 1);

    handle.detachListeners();

    expect(process.listenerCount("SIGINT")).toBe(beforeSigInt);
    expect(process.listenerCount("SIGTERM")).toBe(beforeSigTerm);
  });

  it("shuts down cleanly without ERR_SERVER_NOT_RUNNING if SIGTERM arrives before listen completes", async () => {
    const infoSpy = jest.spyOn(logger, "info").mockImplementation(() => undefined);
    const errorSpy = jest.spyOn(logger, "error").mockImplementation(() => undefined);
    let resolveExited: (() => void) | undefined;
    const exitedPromise = new Promise<void>((resolve) => {
      resolveExited = resolve;
    });
    const exitSpy = jest.fn(() => {
      resolveExited?.();
    });
    const closeDbSpy = jest
      .spyOn(mongoose.connection, "close")
      .mockResolvedValue(undefined as never);

    const beforeSigTermListeners = new Set(process.listeners("SIGTERM"));
    let completeListen: (() => void) | undefined;
    const listenStarted = new Promise<void>((resolve) => {
      const origListen = http.Server.prototype.listen;
      jest.spyOn(http.Server.prototype, "listen").mockImplementationOnce(function (
        this: http.Server,
        ...args: unknown[]
      ) {
        const cb = args.find((arg) => typeof arg === "function") as (() => void) | undefined;
        completeListen = () => {
          cb?.();
        };
        resolve();
        return this;
      } as typeof origListen);
    });

    const startPromise = startServer({
      port: 0,
      connect: jest.fn(async () => undefined),
      exit: exitSpy,
      registerSignals: true,
    });

    await listenStarted;
    const addedSigTerm = process
      .listeners("SIGTERM")
      .find((listener) => !beforeSigTermListeners.has(listener));
    expect(addedSigTerm).toBeDefined();

    // Invoke only the server's newly registered SIGTERM listener directly.
    (addedSigTerm as () => void)();
    await exitedPromise;

    expect(infoSpy).toHaveBeenCalledWith(
      "HTTP server is not listening; closing MongoDB connection."
    );
    expect(closeDbSpy).toHaveBeenCalledTimes(1);
    expect(errorSpy).not.toHaveBeenCalled();
    expect(exitSpy).toHaveBeenCalledTimes(1);
    expect(exitSpy).toHaveBeenCalledWith(0);

    // Late listen callback must not log "Server listening on..." or ERR_SERVER_NOT_RUNNING.
    completeListen?.();
    const handle = await startPromise;
    handles.push(handle);

    expect(errorSpy).not.toHaveBeenCalled();
    expect(
      infoSpy.mock.calls.some(([msg]) => typeof msg === "string" && msg.startsWith("Server listening on"))
    ).toBe(false);
  });
});
