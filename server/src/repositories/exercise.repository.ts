import Exercise, { IExercise } from "../models/Exercise";
import {
  ActivityType,
  BodyPartGroup,
  DEFAULT_ACTIVITY_TYPE,
  TargetMuscleGroup,
  getRawMuscleVariantsForBodyPart,
  getRawMuscleVariantsForTarget,
  resolveLegacyMuscleFilter,
} from "../utils/exerciseTaxonomy";

export interface ExerciseSearchParams {
  q?: string;
  muscle?: string;
  bodyPart?: BodyPartGroup;
  targetMuscles?: TargetMuscleGroup[];
  activityType?: ActivityType;
  equipment?: string;
  difficulty?: "beginner" | "intermediate" | "advanced";
  page: number;
  limit: number;
}

export interface PaginatedExercises {
  exercises: IExercise[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

function buildFieldWithLegacyFallback(
  field: "bodyParts" | "targetMuscles",
  values: readonly string[],
  legacyRawMuscles: readonly string[]
): Record<string, unknown> {
  const normalizedMatch =
    values.length === 1 ? { [field]: values[0] } : { [field]: { $in: values } };

  if (legacyRawMuscles.length === 0) {
    return normalizedMatch;
  }

  return {
    $or: [
      normalizedMatch,
      {
        $and: [
          {
            $or: [{ [field]: { $exists: false } }, { [field]: { $size: 0 } }],
          },
          {
            $or: [
              { primaryMuscles: { $in: legacyRawMuscles } },
              { secondaryMuscles: { $in: legacyRawMuscles } },
            ],
          },
        ],
      },
    ],
  };
}

class ExerciseRepository {
  async searchExercises(params: ExerciseSearchParams): Promise<PaginatedExercises> {
    const {
      q,
      muscle,
      bodyPart,
      targetMuscles,
      activityType,
      equipment,
      difficulty,
      page,
      limit,
    } = params;
    const query: Record<string, unknown> = {};
    const andConditions: Record<string, unknown>[] = [];

    // Use $text search if query string is provided. This utilizes the text index.
    if (q && q.trim() !== "") {
      query.$text = { $search: q.trim() };
    }

    if (bodyPart) {
      andConditions.push(
        buildFieldWithLegacyFallback(
          "bodyParts",
          [bodyPart],
          getRawMuscleVariantsForBodyPart(bodyPart)
        )
      );
    }

    if (targetMuscles && targetMuscles.length > 0) {
      const legacyRawMuscles = Array.from(
        new Set(targetMuscles.flatMap((m) => getRawMuscleVariantsForTarget(m)))
      );
      andConditions.push(
        buildFieldWithLegacyFallback(
          "targetMuscles",
          targetMuscles,
          legacyRawMuscles
        )
      );
    }

    if (activityType) {
      if (activityType === DEFAULT_ACTIVITY_TYPE) {
        andConditions.push({
          $or: [
            { activityType: DEFAULT_ACTIVITY_TYPE },
            { activityType: { $exists: false } },
            { activityType: null },
          ],
        });
      } else {
        andConditions.push({ activityType });
      }
    }

    if (muscle && muscle.trim() !== "") {
      const resolved = resolveLegacyMuscleFilter(muscle);
      if (resolved.kind === "bodyPart") {
        andConditions.push(
          buildFieldWithLegacyFallback(
            "bodyParts",
            [resolved.bodyPart],
            resolved.legacyRawMuscles
          )
        );
      } else if (resolved.kind === "targetMuscle") {
        andConditions.push(
          buildFieldWithLegacyFallback(
            "targetMuscles",
            [resolved.targetMuscle],
            resolved.legacyRawMuscles
          )
        );
      } else {
        andConditions.push({
          $or: [
            { primaryMuscles: resolved.rawMuscle },
            { secondaryMuscles: resolved.rawMuscle },
          ],
        });
      }
    }

    if (equipment && equipment.trim() !== "") {
      andConditions.push({ equipment: equipment.trim() });
    }

    if (difficulty) {
      andConditions.push({ difficulty });
    }

    if (andConditions.length > 0) {
      query.$and = andConditions;
    }

    const skip = (page - 1) * limit;

    // Use projection to sort by textScore if text search is active
    const sortConfig =
      q && q.trim() !== "" ? { score: { $meta: "textScore" } } : { name: 1 };

    const [exercises, total] = await Promise.all([
      Exercise.find(
        query,
        q && q.trim() !== "" ? { score: { $meta: "textScore" } } : undefined
      )
        .sort(sortConfig as any)
        .skip(skip)
        .limit(limit)
        .exec(),
      Exercise.countDocuments(query),
    ]);

    return {
      exercises,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  async getExerciseById(id: string): Promise<IExercise | null> {
    return await Exercise.findById(id).exec();
  }
}

export const exerciseRepository = new ExerciseRepository();
export default exerciseRepository;
