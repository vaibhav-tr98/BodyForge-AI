import { LogLevel, env } from "../config/env";
import { redactString, sanitize } from "./logSanitizer";

export { sanitize };

const LOG_LEVEL_SEVERITY: Record<LogLevel, number> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
};

const resolveNodeEnv = (): string => {
  try {
    return env.nodeEnv;
  } catch {
    const raw = process.env.NODE_ENV?.trim().toLowerCase();
    return raw || "production";
  }
};

const safeRedactMessage = (message: string): string => {
  try {
    return redactString(String(message));
  } catch {
    return "[Unreadable Log Message]";
  }
};

const formatMessage = (level: LogLevel, message: string, meta?: unknown): string => {
  const timestamp = new Date().toISOString();
  const levelTag = `[${level.toUpperCase()}]`;
  let formatted = `${timestamp} ${levelTag}: ${safeRedactMessage(message)}`;

  if (meta !== undefined) {
    let sanitizedMeta: unknown;
    try {
      sanitizedMeta = sanitize(meta, new WeakSet<object>(), {
        includeStack: resolveNodeEnv() === "development",
      });
    } catch {
      sanitizedMeta = "[Unserializable Meta]";
    }
    if (typeof sanitizedMeta === "object" && sanitizedMeta !== null) {
      try {
        formatted += ` ${JSON.stringify(sanitizedMeta)}`;
      } catch {
        formatted += ` [Unserializable Meta]`;
      }
    } else {
      formatted += ` ${String(sanitizedMeta)}`;
    }
  }

  return formatted;
};

class Logger {
  private currentLogLevel(): LogLevel {
    try {
      return env.logLevel;
    } catch {
      return "info";
    }
  }

  private shouldLog(level: LogLevel): boolean {
    const activeLevel = this.currentLogLevel();
    return LOG_LEVEL_SEVERITY[level] >= LOG_LEVEL_SEVERITY[activeLevel];
  }

  public debug(message: string, meta?: unknown): void {
    if (this.shouldLog("debug")) {
      console.debug(formatMessage("debug", message, meta));
    }
  }

  public info(message: string, meta?: unknown): void {
    if (this.shouldLog("info")) {
      console.info(formatMessage("info", message, meta));
    }
  }

  public warn(message: string, meta?: unknown): void {
    if (this.shouldLog("warn")) {
      console.warn(formatMessage("warn", message, meta));
    }
  }

  public error(message: string, error?: unknown, meta?: unknown): void {
    if (this.shouldLog("error")) {
      let combinedMeta: unknown = meta;
      if (error !== undefined) {
        combinedMeta = meta !== undefined ? { error, meta } : error;
      }
      console.error(formatMessage("error", message, combinedMeta));
    }
  }
}

export const logger = new Logger();
export default logger;
