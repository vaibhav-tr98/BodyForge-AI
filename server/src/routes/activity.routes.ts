import { Router } from "express";
import { getActivities } from "../controllers/activity.controller";
import { authenticate } from "../middleware/auth.middleware";
import { readLimiter } from "../middleware/rateLimit.middleware";
import { validateQuery } from "../middleware/validation.middleware";
import { searchActivitiesSchema } from "../validation/activity.validation";

const router = Router();

router.use(authenticate);
router.use(readLimiter);

router.get("/", validateQuery(searchActivitiesSchema), getActivities);

export default router;
