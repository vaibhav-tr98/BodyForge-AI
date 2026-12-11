import { Request, Response } from "express";

export interface RequestAbortContext {
  signal: AbortSignal;
  isDisconnected: () => boolean;
  cleanup: () => void;
}

/**
 * Links Express request/response lifecycle events (`aborted` and premature `close`)
 * to an AbortController so downstream AI/async calls cancel cleanly on client disconnect
 * and handlers avoid writing to closed sockets.
 */
export function createRequestAbortContext(
  req: Request,
  res: Response
): RequestAbortContext {
  const abortController = new AbortController();

  const onClose = () => {
    if (!res.writableEnded && !res.writableFinished) {
      abortController.abort(new Error("Client connection closed"));
    }
  };

  const onReqAborted = () => {
    if (!res.writableEnded && !res.writableFinished) {
      abortController.abort(new Error("Request aborted by client"));
    }
  };

  if (typeof res.on === "function") {
    res.on("close", onClose);
  }
  if (typeof req.on === "function") {
    req.on("aborted", onReqAborted);
  }

  return {
    signal: abortController.signal,
    isDisconnected: () =>
      abortController.signal.aborted ||
      Boolean((req as { isAborted?: boolean }).isAborted) ||
      Boolean(res.writableEnded) ||
      Boolean(res.destroyed) ||
      Boolean(res.socket?.destroyed),
    cleanup: () => {
      if (typeof res.removeListener === "function") {
        res.removeListener("close", onClose);
      }
      if (typeof req.removeListener === "function") {
        req.removeListener("aborted", onReqAborted);
      }
    },
  };
}
