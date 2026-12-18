import { Document, Schema, model } from "mongoose";
import {
  ACTIVITY_TYPES,
  ActivityType,
  BODY_PART_GROUPS,
  BodyPartGroup,
  TARGET_MUSCLE_GROUPS,
  TargetMuscleGroup,
  deriveExerciseTaxonomy,
  resolveActivityType,
} from "../utils/exerciseTaxonomy";

export interface IExercise extends Document {
  name: string;
  category?: string;
  equipment?: string;
  primaryMuscles: string[];
  secondaryMuscles: string[];
  activityType: ActivityType;
  bodyParts: BodyPartGroup[];
  targetMuscles: TargetMuscleGroup[];
  difficulty: "beginner" | "intermediate" | "advanced";
  instructions: string[];
}

const exerciseSchema = new Schema<IExercise>(
  {
    name: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      minlength: 1,
      maxlength: 200,
    },
    category: {
      type: String,
      trim: true,
    },
    equipment: {
      type: String,
      trim: true,
    },
    primaryMuscles: {
      type: [String],
      default: [],
    },
    secondaryMuscles: {
      type: [String],
      default: [],
    },
    activityType: {
      type: String,
      enum: ACTIVITY_TYPES,
      default: function (this: Partial<IExercise>) {
        return resolveActivityType(this.category);
      },
      required: true,
    },
    bodyParts: {
      type: [String],
      enum: BODY_PART_GROUPS,
      default: [],
    },
    targetMuscles: {
      type: [String],
      enum: TARGET_MUSCLE_GROUPS,
      default: [],
    },
    difficulty: {
      type: String,
      enum: ["beginner", "intermediate", "advanced"],
      required: true,
    },
    instructions: {
      type: [String],
      default: [],
    },
  },
  { timestamps: true }
);

exerciseSchema.pre("validate", function () {
  const hasNormalizedBodyParts =
    Array.isArray(this.bodyParts) && this.bodyParts.length > 0;
  const hasNormalizedTargets =
    Array.isArray(this.targetMuscles) && this.targetMuscles.length > 0;

  if (!hasNormalizedBodyParts && !hasNormalizedTargets) {
    const derived = deriveExerciseTaxonomy({
      primaryMuscles: this.primaryMuscles,
      secondaryMuscles: this.secondaryMuscles,
      category: this.category,
      activityType: this.activityType,
    });
    this.bodyParts = derived.bodyParts;
    this.targetMuscles = derived.targetMuscles;
  }
});

// Indexes for scalable querying
exerciseSchema.index({ name: "text" }); // Text index for performant search
exerciseSchema.index({ primaryMuscles: 1 });
exerciseSchema.index({ activityType: 1 });
exerciseSchema.index({ bodyParts: 1 });
exerciseSchema.index({ targetMuscles: 1 });
exerciseSchema.index({ equipment: 1 });
exerciseSchema.index({ difficulty: 1 });

const Exercise = model<IExercise>("Exercise", exerciseSchema);

export default Exercise;
