import { z } from "zod";
import {
  CATALOG_ACTIVITY_TYPES,
  CatalogActivityType,
  TRACKING_PROFILES,
  TrackingProfile,
} from "../data/activityCatalog";

const normalizeOptionalEnum = <T extends readonly string[]>(
  allowedValues: T,
  fieldName: string
) =>
  z
    .string()
    .trim()
    .max(50, `${fieldName} is too long`)
    .optional()
    .transform((val, ctx) => {
      if (val === undefined || val === "") {
        return undefined;
      }

      const normalized = val.toLowerCase();
      if (!allowedValues.includes(normalized)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Invalid ${fieldName} "${val}". Allowed values: ${allowedValues.join(", ")}`,
        });
        return z.NEVER;
      }

      return normalized as T[number];
    });

export const searchActivitiesSchema = z
  .object({
    activityType: normalizeOptionalEnum<typeof CATALOG_ACTIVITY_TYPES>(
      CATALOG_ACTIVITY_TYPES,
      "activityType"
    ) as unknown as z.ZodType<CatalogActivityType | undefined>,
    trackingProfile: normalizeOptionalEnum<typeof TRACKING_PROFILES>(
      TRACKING_PROFILES,
      "trackingProfile"
    ) as unknown as z.ZodType<TrackingProfile | undefined>,
    q: z
      .string()
      .trim()
      .max(100, "Search query is too long")
      .optional()
      .transform((val) => (val === "" ? undefined : val)),
    page: z.coerce
      .number()
      .int("Page must be an integer")
      .min(1, "Page must be at least 1")
      .default(1),
    limit: z.coerce
      .number()
      .int("Limit must be an integer")
      .min(1, "Limit must be at least 1")
      .max(100, "Limit cannot exceed 100")
      .default(20),
  })
  .strict();

export type SearchActivitiesQuery = z.infer<typeof searchActivitiesSchema>;
