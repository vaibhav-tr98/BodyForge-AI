import mongoose from "mongoose";
import { z } from "zod";

export const sessionIdParamSchema = z.object({
  id: z
    .string({ message: "Invalid session ID" })
    .refine((val) => mongoose.isObjectIdOrHexString(val), {
      message: "Invalid session ID",
    }),
});

export const startSessionSchema = z.object({
  workoutId: z
    .string({ message: "Invalid workout ID" })
    .refine((val) => mongoose.isObjectIdOrHexString(val), {
      message: "Invalid workout ID",
    }),
  programContext: z
    .object({
      programId: z
        .string({ message: "Invalid program ID" })
        .refine((val) => mongoose.isObjectIdOrHexString(val), {
          message: "Invalid program ID",
        }),
      programWeek: z.number().int().min(0),
      programDay: z.number().int().min(0),
    })
    .optional(),
});

const optionalRirSchema = z
  .number({ message: "RIR must be a number between 0 and 10" })
  .int("RIR must be an integer")
  .min(0, "RIR must be >= 0")
  .max(10, "RIR must be <= 10")
  .nullable()
  .optional();

const optionalExecutionOrderSchema = z
  .number({ message: "Execution order must be a positive integer" })
  .int("Execution order must be an integer")
  .min(1, "Execution order must be >= 1")
  .nullable()
  .optional();

type ValidatedSessionSet = {
  setNumber: number;
  weight: number;
  reps: number;
  completed: boolean;
  rir?: number;
};

type ValidatedPreviousSet = {
  setNumber: number;
  weight: number;
  reps: number;
  rir?: number;
};

type ValidatedSessionExercise = {
  exerciseName: string;
  plannedSets: number;
  plannedReps: number;
  plannedWeight?: number;
  executionOrder?: number;
  progressionInsight?: {
    reason: string;
    previousWeight?: number;
    previousReps?: number;
    previousTotalReps?: number;
    previousSets?: ValidatedPreviousSet[];
  };
  sets: ValidatedSessionSet[];
};

export const sessionSetSchema = z
  .object({
    setNumber: z.number().int().min(1, "Set number must be >= 1"),
    weight: z.number().min(0, "Weight must be >= 0"),
    reps: z.number().int().min(1, "Reps must be >= 1"),
    completed: z.boolean(),
    rir: optionalRirSchema,
  })
  .strict()
  .transform((set): ValidatedSessionSet => {
    if (set.rir === null || set.rir === undefined) {
      const { rir: _omitted, ...rest } = set;
      return rest;
    }
    return {
      ...set,
      rir: set.rir,
    };
  });

export const sessionExerciseSchema = z
  .object({
    exerciseName: z.string().min(1, "Exercise name is required").max(100),
    plannedSets: z.number().int().min(1),
    plannedReps: z.number().int().min(1),
    plannedWeight: z.number().min(0).optional(),
    executionOrder: optionalExecutionOrderSchema,
    progressionInsight: z
      .object({
        reason: z.string(),
        previousWeight: z.number().optional(),
        previousReps: z.number().optional(),
        previousTotalReps: z.number().optional(),
        previousSets: z
          .array(
            z
              .object({
                setNumber: z.number().int().min(1),
                weight: z.number().min(0),
                reps: z.number().min(1),
                rir: optionalRirSchema,
              })
              .transform((prevSet): ValidatedPreviousSet => {
                if (prevSet.rir === null || prevSet.rir === undefined) {
                  const { rir: _omitted, ...rest } = prevSet;
                  return rest;
                }
                return {
                  ...prevSet,
                  rir: prevSet.rir,
                };
              })
          )
          .optional(),
      })
      .optional(),
    sets: z.array(sessionSetSchema).max(50, "Maximum of 50 sets allowed per exercise"),
  })
  .strict()
  .transform((exercise): ValidatedSessionExercise => {
    if (exercise.executionOrder === null || exercise.executionOrder === undefined) {
      const { executionOrder: _omitted, ...rest } = exercise;
      return rest;
    }
    return {
      ...exercise,
      executionOrder: exercise.executionOrder,
    };
  });

export const updateSessionSchema = z
  .object({
    exercises: z.array(sessionExerciseSchema).max(100, "Maximum of 100 exercises allowed per session"),
    expectedUpdatedAt: z.string().datetime().optional()
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: "A valid session update is required",
  })
  .superRefine((data, ctx) => {
    const seenOrders = new Set<number>();
    data.exercises.forEach((ex, index) => {
      if (typeof ex.executionOrder === "number") {
        if (seenOrders.has(ex.executionOrder)) {
          ctx.addIssue({
            code: "custom",
            message: "Duplicate executionOrder values are not allowed in the same session",
            path: ["exercises", index, "executionOrder"],
          });
        } else {
          seenOrders.add(ex.executionOrder);
        }
      }
    });
  });

export const completeSessionSchema = z
  .object({
    expectedUpdatedAt: z.string().datetime().optional()
  })
  .strict();
