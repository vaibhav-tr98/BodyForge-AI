import { NextFunction, Request, Response } from "express";
import { ActivitySearchParams } from "../repositories/activity.repository";
import { activityService } from "../services/activity.service";

export const getActivities = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.authenticatedUserId) {
      res.status(401).json({ success: false, message: "Authentication required" });
      return;
    }

    const params = req.query as unknown as ActivitySearchParams;
    const result = await activityService.searchActivities(params);

    res.status(200).json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
};
