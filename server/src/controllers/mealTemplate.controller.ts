import { Request, Response, NextFunction } from "express";
import { mealTemplateService } from "../services/mealTemplate.service";
import { MealCategory } from "../models/MealTemplate";

const getAuthenticatedUserId = (req: Request, res: Response): string | undefined => {
  if (!req.authenticatedUserId) {
    res.status(401).json({ success: false, message: "Authentication required" });
    return undefined;
  }
  return req.authenticatedUserId;
};

class MealTemplateController {
  public listTemplates = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = getAuthenticatedUserId(req, res);
      if (!userId) return;

      const { favoritesOnly, category, page, limit } = req.query as {
        favoritesOnly?: "true" | "false";
        category?: MealCategory;
        page?: string;
        limit?: string;
      };

      const result = await mealTemplateService.listTemplates(userId, {
        favoritesOnly: favoritesOnly === "true",
        category,
        page: page ? Number(page) : 1,
        limit: limit ? Number(limit) : 20,
      });

      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  };

  public getTemplateById = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = getAuthenticatedUserId(req, res);
      if (!userId) return;

      const template = await mealTemplateService.getTemplateById(userId, req.params.id as string);
      res.status(200).json({ success: true, data: template });
    } catch (error) {
      next(error);
    }
  };

  public createTemplate = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = getAuthenticatedUserId(req, res);
      if (!userId) return;

      const template = await mealTemplateService.createTemplate(userId, req.body);
      res.status(201).json({ success: true, data: template });
    } catch (error) {
      next(error);
    }
  };

  public updateTemplate = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = getAuthenticatedUserId(req, res);
      if (!userId) return;

      const template = await mealTemplateService.updateTemplate(
        userId,
        req.params.id as string,
        req.body
      );
      res.status(200).json({ success: true, data: template });
    } catch (error) {
      next(error);
    }
  };

  public setFavorite = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = getAuthenticatedUserId(req, res);
      if (!userId) return;

      const template = await mealTemplateService.setFavorite(
        userId,
        req.params.id as string,
        req.body.isFavorite
      );
      res.status(200).json({ success: true, data: template });
    } catch (error) {
      next(error);
    }
  };

  public deleteTemplate = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = getAuthenticatedUserId(req, res);
      if (!userId) return;

      await mealTemplateService.deleteTemplate(userId, req.params.id as string);
      res.status(200).json({ success: true, data: null });
    } catch (error) {
      next(error);
    }
  };

  public getRecentMeals = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = getAuthenticatedUserId(req, res);
      if (!userId) return;

      const limit = req.query.limit ? Number(req.query.limit) : 10;
      const recentMeals = await mealTemplateService.getRecentMeals(userId, limit);
      res.status(200).json({ success: true, data: recentMeals });
    } catch (error) {
      next(error);
    }
  };

  public quickLogMeal = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = getAuthenticatedUserId(req, res);
      if (!userId) return;

      const { body, replayed } = await mealTemplateService.quickLogMeal(userId, req.body);
      res.status(replayed ? 200 : 201).json({ success: true, data: body });
    } catch (error) {
      next(error);
    }
  };
}

export const mealTemplateController = new MealTemplateController();
export default mealTemplateController;
