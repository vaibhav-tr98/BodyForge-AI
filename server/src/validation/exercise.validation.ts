import mongoose from "mongoose";
import { z } from "zod";
import {
  ACTIVITY_TYPES,
  BODY_PART_GROUPS,
  TARGET_MUSCLE_GROUPS,
  TargetMuscleGroup,
  normalizeActivityType,
  normalizeBodyPartGroup,
  normalizeTargetMuscle,
} from "../utils/exerciseTaxonomy";

export const exerciseIdParamSchema = z.object({
  id: z
    .string({ message: "Invalid exercise ID" })
    .refine((val) => mongoose.isObjectIdOrHexString(val), {
      message: "Invalid exercise ID",
    }),
});

export const searchExercisesSchema = z
  .object({
    q: z
      .string()
      .trim()
      .max(100, "Search query is too long")
      .optional()
      .transform((val) => (val === "" ? undefined : val)),
    muscle: z
      .string()
      .trim()
      .max(50, "Muscle name is too long")
      .optional()
      .transform((val) => (val === "" ? undefined : val)),
    bodyPart: z
      .string()
      .trim()
      .max(50, "Body part name is too long")
      .optional()
      .transform((val, ctx) => {
        if (val === undefined || val === "") return undefined;
        const normalized = normalizeBodyPartGroup(val);
        if (!normalized) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `Invalid bodyPart "${val}". Allowed values: ${BODY_PART_GROUPS.join(", ")}`,
          });
          return z.NEVER;
        }
        return normalized;
      }),
    targetMuscles: z
      .union([z.string(), z.array(z.string())])
      .optional()
      .transform((raw, ctx) => {
        if (raw === undefined) return undefined;
        const parts = (Array.isArray(raw) ? raw : [raw])
          .flatMap((entry) => entry.split(","))
          .map((s) => s.trim())
          .filter((s) => s.length > 0);

        if (parts.length === 0) return undefined;
        if (parts.length > 20) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: "Too many targetMuscles specified",
          });
          return z.NEVER;
        }

        const normalized: TargetMuscleGroup[] = [];
        const seen = new Set<TargetMuscleGroup>();
        for (const part of parts) {
          const mapped = normalizeTargetMuscle(part);
          if (!mapped) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message: `Invalid target muscle "${part}". Allowed values: ${TARGET_MUSCLE_GROUPS.join(", ")}`,
            });
            return z.NEVER;
          }
          if (!seen.has(mapped)) {
            seen.add(mapped);
            normalized.push(mapped);
          }
        }
        return normalized;
      }),
    activityType: z
      .string()
      .trim()
      .max(50, "Activity type is too long")
      .optional()
      .transform((val, ctx) => {
        if (val === undefined || val === "") return undefined;
        const normalized = normalizeActivityType(val);
        if (!normalized) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `Invalid activityType "${val}". Allowed values: ${ACTIVITY_TYPES.join(", ")}`,
          });
          return z.NEVER;
        }
        return normalized;
      }),
    equipment: z
      .string()
      .trim()
      .max(50, "Equipment name is too long")
      .optional()
      .transform((val) => (val === "" ? undefined : val)),
    difficulty: z
      .enum(["beginner", "intermediate", "advanced"] as const, {
        message: "Difficulty must be beginner, intermediate, or advanced",
      })
      .or(z.literal(""))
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
      .max(1000, "Limit cannot exceed 1000")
      .default(20),
  })
  .strict();

export type SearchExercisesQuery = z.infer<typeof searchExercisesSchema>;
