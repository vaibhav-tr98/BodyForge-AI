import { Document, Schema, Types, model } from "mongoose";

export interface IWorkoutSessionSet {
  setNumber: number;
  weight: number;
  reps: number;
  completed: boolean;
  rir?: number;
}

export interface IPreviousWorkoutSet {
  setNumber: number;
  weight: number;
  reps: number;
  rir?: number;
}

export interface IWorkoutSessionExercise {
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
    previousSets?: IPreviousWorkoutSet[];
  };
  sets: IWorkoutSessionSet[];
}

export interface IWorkoutSession extends Document {
  user: Types.ObjectId;
  workout: Types.ObjectId;
  startedAt: Date;
  completedAt?: Date | null;
  status: "active" | "completed";
  exercises: IWorkoutSessionExercise[];
  programId?: Types.ObjectId;
  programWeek?: number;
  programDay?: number;
  createdAt: Date;
  updatedAt: Date;
}

const workoutSessionSetSchema = new Schema<IWorkoutSessionSet>(
  {
    setNumber: { type: Number, required: true, min: 1 },
    weight: { type: Number, required: true, min: 0 },
    reps: { type: Number, required: true, min: 0 },
    completed: { type: Boolean, default: false },
    rir: {
      type: Number,
      required: false,
      min: [0, "RIR must be between 0 and 10"],
      max: [10, "RIR must be between 0 and 10"],
      validate: {
        validator: (value: unknown) =>
          value === undefined || value === null || Number.isInteger(value),
        message: "RIR must be an integer between 0 and 10",
      },
    },
  },
  { _id: false }
);

const previousWorkoutSetSchema = new Schema<IPreviousWorkoutSet>(
  {
    setNumber: { type: Number, required: true, min: 1 },
    weight: { type: Number, required: true, min: 0 },
    reps: { type: Number, required: true, min: 1 },
    rir: {
      type: Number,
      required: false,
      min: [0, "RIR must be between 0 and 10"],
      max: [10, "RIR must be between 0 and 10"],
      validate: {
        validator: (value: unknown) =>
          value === undefined || value === null || Number.isInteger(value),
        message: "RIR must be an integer between 0 and 10",
      },
    },
  },
  { _id: false }
);

const workoutSessionExerciseSchema = new Schema<IWorkoutSessionExercise>(
  {
    exerciseName: { type: String, required: true, trim: true },
    plannedSets: { type: Number, required: true, min: 1 },
    plannedReps: { type: Number, required: true, min: 1 },
    plannedWeight: { type: Number, min: 0 },
    executionOrder: {
      type: Number,
      required: false,
      min: [1, "Execution order must be at least 1"],
      validate: {
        validator: (value: unknown) =>
          value === undefined || value === null || Number.isInteger(value),
        message: "Execution order must be a positive integer",
      },
    },
    progressionInsight: {
      type: new Schema({
        reason: { type: String, required: true },
        previousWeight: { type: Number },
        previousReps: { type: Number },
        previousTotalReps: { type: Number },
        previousSets: { type: [previousWorkoutSetSchema], default: undefined },
      }, { _id: false }),
      required: false
    },
    sets: { type: [workoutSessionSetSchema], default: [] },
  },
  { _id: false }
);

const workoutSessionSchema = new Schema<IWorkoutSession>(
  {
    user: { type: Schema.Types.ObjectId, ref: "User", required: true },
    workout: { type: Schema.Types.ObjectId, ref: "Workout", required: true },
    startedAt: { type: Date, required: true, default: Date.now },
    completedAt: { type: Date, default: null },
    status: {
      type: String,
      enum: ["active", "completed"],
      default: "active",
      required: true,
    },
    exercises: { type: [workoutSessionExerciseSchema], required: true },
    programId: { type: Schema.Types.ObjectId, ref: "Program", required: false },
    programWeek: { type: Number, required: false },
    programDay: { type: Number, required: false },
  },
  { timestamps: true }
);

workoutSessionSchema.index({ user: 1, startedAt: -1 });
workoutSessionSchema.index({ user: 1, status: 1 });
workoutSessionSchema.index({ user: 1, status: 1, completedAt: -1 });
workoutSessionSchema.index({ user: 1, programId: 1, programWeek: 1, programDay: 1, status: 1 });

const WorkoutSession = model<IWorkoutSession>("WorkoutSession", workoutSessionSchema);

export default WorkoutSession;
