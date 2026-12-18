import { NextFunction, Request, Response } from "express";
import { activitySessionService } from "../services/activitySession.service";
import {
  AbandonActivitySessionInput,
  CompleteActivitySessionInput,
  CreateManualActivitySessionBody,
  ListActivitySessionsQuery,
  StartActivitySessionInput,
} from "../validation/activitySession.validation";

const requireAuthenticatedUserId = (
  req: Request,
  res: Response
): string | undefined => {
  if (!req.authenticatedUserId) {
    res.status(401).json({ success: false, message: "Authentication required" });
    return undefined;
  }
  return req.authenticatedUserId;
};

export const startActivitySession = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  const userId = requireAuthenticatedUserId(req, res);
  if (!userId) return;

  try {
    const session = await activitySessionService.startSession(
      userId,
      req.body as StartActivitySessionInput
    );
    res.status(201).json({ success: true, data: { session } });
  } catch (error) {
    next(error);
  }
};

export const completeActivitySession = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  const userId = requireAuthenticatedUserId(req, res);
  if (!userId) return;

  try {
    const session = await activitySessionService.completeSession(
      req.params.id as string,
      userId,
      req.body as CompleteActivitySessionInput
    );
    res.status(200).json({ success: true, data: { session } });
  } catch (error) {
    next(error);
  }
};

export const abandonActivitySession = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  const userId = requireAuthenticatedUserId(req, res);
  if (!userId) return;

  try {
    const session = await activitySessionService.abandonSession(
      req.params.id as string,
      userId,
      req.body as AbandonActivitySessionInput
    );
    res.status(200).json({ success: true, data: { session } });
  } catch (error) {
    next(error);
  }
};

export const createManualActivitySession = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  const userId = requireAuthenticatedUserId(req, res);
  if (!userId) return;

  try {
    const session = await activitySessionService.logManualSession(
      userId,
      req.body as CreateManualActivitySessionBody
    );
    res.status(201).json({ success: true, data: { session } });
  } catch (error) {
    next(error);
  }
};

export const getActivitySessions = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  const userId = requireAuthenticatedUserId(req, res);
  if (!userId) return;

  try {
    const query = req.query as unknown as ListActivitySessionsQuery;
    const result = await activitySessionService.getHistory({
      userId,
      activityType: query.activityType,
      activitySlug: query.activitySlug,
      status: query.status,
      from: query.from,
      to: query.to,
      page: query.page,
      limit: query.limit,
    });
    res.status(200).json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
};

export const getActivitySessionById = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  const userId = requireAuthenticatedUserId(req, res);
  if (!userId) return;

  try {
    const session = await activitySessionService.getSessionById(
      req.params.id as string,
      userId
    );
    res.status(200).json({ success: true, data: { session } });
  } catch (error) {
    next(error);
  }
};
