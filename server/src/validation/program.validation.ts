import mongoose from "mongoose";
import { z } from "zod";

export const programIdParamSchema = z.object({
  id: z
    .string({ message: "Invalid program ID" })
    .refine((val) => mongoose.isObjectIdOrHexString(val), {
      message: "Invalid program ID",
    }),
});

const programDaySchema = z
  .object({
    dayIndex: z.number().int().min(0).max(6),
    workoutId: z
      .string({ message: "Invalid workout ID" })
      .refine((val) => mongoose.isObjectIdOrHexString(val), {
        message: "Invalid workout ID",
      })
      .nullable(),
  })
  .strict();

const programWeekSchema = z
  .object({
    days: z
      .array(programDaySchema)
      .length(7, "A week must have exactly 7 days")
      .refine(
        (days) => {
          const indices = new Set(days.map((d) => d.dayIndex));
          return indices.size === 7 && Array.from({ length: 7 }, (_, i) => indices.has(i)).every(Boolean);
        },
        { message: "A week must have exactly 7 days with unique indices 0-6" }
      ),
  })
  .strict();

const baseProgramFields = {
  name: z
    .string({ message: "Program name is required" })
    .trim()
    .min(1, "Program name is required")
    .max(120, "Program name must be at most 120 characters"),
  goal: z.string().trim().max(500, "Goal must be at most 500 characters").optional(),
  startDate: z
    .string({ message: "Start date is required" })
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Start date must be in YYYY-MM-DD format"),
  timezone: z
    .string({ message: "Timezone is required" })
    .trim()
    .min(1, "Timezone is required")
    .max(100, "Timezone must be at most 100 characters"),
  weeks: z
    .array(programWeekSchema)
    .min(1, "A program must be between 1 and 52 weeks")
    .max(52, "A program must be between 1 and 52 weeks"),
};

export const createProgramSchema = z.object(baseProgramFields).strict();

export const updateProgramSchema = z
  .object({
    name: baseProgramFields.name.optional(),
    goal: baseProgramFields.goal,
    startDate: baseProgramFields.startDate.optional(),
    timezone: baseProgramFields.timezone.optional(),
    weeks: baseProgramFields.weeks.optional(),
    status: z.enum(["draft", "active", "completed", "archived"]).optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field is required for update",
  });

export type ProgramIdParamInput = z.infer<typeof programIdParamSchema>;
export type CreateProgramInput = z.infer<typeof createProgramSchema>;
export type UpdateProgramInput = z.infer<typeof updateProgramSchema>;
