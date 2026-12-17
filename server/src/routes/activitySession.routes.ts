import { Router } from "express";
import {
  abandonActivitySession,
  completeActivitySession,
  createManualActivitySession,
  getActivitySessionById,
  getActivitySessions,
  startActivitySession,
} from "../controllers/activitySession.controller";
import { authenticate } from "../middleware/auth.middleware";
import { apiMethodLimiter } from "../middleware/rateLimit.middleware";
import {
  validateBody,
  validateParams,
  validateQuery,
  validateRequest,
} from "../middleware/validation.middleware";
import {
  abandonActivitySessionSchema,
  activitySessionIdParamSchema,
  completeActivitySessionSchema,
  createManualActivitySessionSchema,
  listActivitySessionsQuerySchema,
  startActivitySessionSchema,
} from "../validation/activitySession.validation";

const router = Router();

router.use(authenticate);
router.use(apiMethodLimiter);

router.post(
  "/start",
  validateBody(startActivitySessionSchema),
  startActivitySession
);
router.post(
  "/",
  validateBody(createManualActivitySessionSchema),
  createManualActivitySession
);
router.get(
  "/",
  validateQuery(listActivitySessionsQuerySchema),
  getActivitySessions
);
router.get(
  "/:id",
  validateParams(activitySessionIdParamSchema),
  getActivitySessionById
);
router.post(
  "/:id/complete",
  validateRequest({
    params: activitySessionIdParamSchema,
    body: completeActivitySessionSchema,
  }),
  completeActivitySession
);
router.post(
  "/:id/abandon",
  validateRequest({
    params: activitySessionIdParamSchema,
    body: abandonActivitySessionSchema,
  }),
  abandonActivitySession
);

export default router;
