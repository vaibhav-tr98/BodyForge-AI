import http from "http";
import type { AddressInfo } from "net";
import mongoose from "mongoose";
import app from "./app";
import connectDB from "./config/db";
import { env } from "./config/env";
import logger from "./utils/logger";

export const DEFAULT_BIND_HOST = "0.0.0.0";
export const SHUTDOWN_TIMEOUT_MS = 10_000;

export interface StartServerOptions {
  port?: number;
  host?: string;
  connect?: (mongoUri: string) => Promise<void>;
  exit?: (code: number) => void;
  registerSignals?: boolean;
  shutdownTimeoutMs?: number;
}

export interface ServerHandle {
  server: http.Server;
  shutdown: (signal: string) => Promise<void>;
  detachListeners: () => void;
}

export function formatBoundAddress(
  address: AddressInfo | string | null,
  fallbackHost: string,
  fallbackPort: number
): string {
  if (typeof address === "string") {
    return address;
  }
  if (address && typeof address === "object") {
    const formattedHost = address.family === "IPv6" ? `[${address.address}]` : address.address;
    return `${formattedHost}:${address.port}`;
  }
  return `${fallbackHost}:${fallbackPort}`;
}

export async function startServer(options: StartServerOptions = {}): Promise<ServerHandle> {
  const port = options.port ?? env.port;
  const host = options.host ?? DEFAULT_BIND_HOST;
  const connect = options.connect ?? connectDB;
  const exit = options.exit ?? ((code: number) => process.exit(code));
  const registerSignals = options.registerSignals ?? true;
  const shutdownTimeoutMs = options.shutdownTimeoutMs ?? SHUTDOWN_TIMEOUT_MS;
  let hasExited = false;
  const exitOnce = (code: number) => {
    if (!hasExited) {
      hasExited = true;
      exit(code);
    }
  };

  try {
    await connect(env.mongoUri);

    const server = http.createServer(app);
    let isShuttingDown = false;
    let forceExitTimer: ReturnType<typeof setTimeout> | undefined;
    let pendingListenErrorListener: ((err: NodeJS.ErrnoException) => void) | undefined;

    const clearForceExitTimer = () => {
      if (forceExitTimer !== undefined) {
        clearTimeout(forceExitTimer);
        forceExitTimer = undefined;
      }
    };

    const handleServerError = (error: NodeJS.ErrnoException) => {
      logger.error("HTTP server error:", error, {
        code: error.code,
        syscall: error.syscall,
        host,
        port,
      });
      exitOnce(1);
    };

    const handleMongoDisconnected = () => {
      if (!isShuttingDown) {
        logger.warn("MongoDB disconnected.");
      }
    };

    const handleMongoError = (error: unknown) => {
      logger.error("MongoDB connection error:", error);
    };

    const finishShutdown = async (closeError?: Error): Promise<void> => {
      let exitCode = closeError ? 1 : 0;
      try {
        await mongoose.connection.close();
        logger.info("MongoDB connection closed.");
      } catch (err) {
        logger.error("Error closing MongoDB connection:", err);
        exitCode = 1;
      } finally {
        clearForceExitTimer();
        exitOnce(exitCode);
      }
    };

    const shutdown = async (signal: string): Promise<void> => {
      if (isShuttingDown) {
        logger.info(`Received ${signal} while shutdown is already in progress; ignoring duplicate signal.`);
        return;
      }
      isShuttingDown = true;
      logger.info(`Received ${signal}. Shutting down gracefully...`);

      // Keep the shutdown timeout active across both HTTP server close and MongoDB close.
      forceExitTimer = setTimeout(() => {
        forceExitTimer = undefined;
        logger.error("Could not close connections in time, forcefully shutting down");
        exitOnce(1);
      }, shutdownTimeoutMs);

      if (!server.listening) {
        logger.info("HTTP server is not listening; closing MongoDB connection.");
        await finishShutdown();
        return;
      }

      await new Promise<void>((resolve) => {
        server.close(async (closeError) => {
          if (closeError) {
            logger.error("Error closing HTTP server:", closeError);
          } else {
            logger.info("HTTP server closed.");
          }
          try {
            await finishShutdown(closeError);
          } finally {
            resolve();
          }
        });
      });
    };

    const handleSigInt = () => {
      void shutdown("SIGINT");
    };
    const handleSigTerm = () => {
      void shutdown("SIGTERM");
    };

    const detachListeners = () => {
      clearForceExitTimer();
      if (pendingListenErrorListener !== undefined) {
        server.off("error", pendingListenErrorListener);
        pendingListenErrorListener = undefined;
      }
      server.off("error", handleServerError);
      mongoose.connection.off("disconnected", handleMongoDisconnected);
      mongoose.connection.off("error", handleMongoError);
      if (registerSignals) {
        process.off("SIGINT", handleSigInt);
        process.off("SIGTERM", handleSigTerm);
      }
    };

    // Attach MongoDB lifecycle listeners after connect() succeeds (initial connect errors exit in connectDB).
    mongoose.connection.on("disconnected", handleMongoDisconnected);
    mongoose.connection.on("error", handleMongoError);

    if (registerSignals) {
      process.on("SIGINT", handleSigInt);
      process.on("SIGTERM", handleSigTerm);
    }

    await new Promise<void>((resolve, reject) => {
      let listenSettled = false;
      const cleanupListenFailure = () => {
        if (listenSettled) {
          return false;
        }
        listenSettled = true;
        detachListeners();
        return true;
      };
      const onListenError = (err: NodeJS.ErrnoException) => {
        if (!cleanupListenFailure()) {
          return;
        }
        logger.error("HTTP server error:", err, {
          code: err.code,
          syscall: err.syscall,
          host,
          port,
        });
        reject(err);
      };
      pendingListenErrorListener = onListenError;
      server.once("error", onListenError);
      try {
        server.listen(port, host, () => {
          if (listenSettled) {
            return;
          }
          listenSettled = true;
          server.off("error", onListenError);
          pendingListenErrorListener = undefined;
          // Attach runtime fatal error listener immediately once bound.
          server.on("error", handleServerError);
          if (isShuttingDown) {
            if (server.listening) {
              server.close((closeError) => {
                if (closeError) {
                  logger.error("Error closing HTTP server:", closeError);
                }
              });
            }
            resolve();
            return;
          }
          const bound = formatBoundAddress(server.address(), host, port);
          logger.info(`Server listening on ${bound}`);
          resolve();
        });
      } catch (syncError) {
        cleanupListenFailure();
        reject(syncError);
      }
    });

    return { server, shutdown, detachListeners };
  } catch (error) {
    logger.error("Failed to start server:", error);
    exitOnce(1);
    throw error;
  }
}

if (require.main === module) {
  void startServer();
}
