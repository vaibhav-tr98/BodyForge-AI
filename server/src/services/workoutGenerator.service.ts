import { WorkoutGeneratorRequest, GeneratedWorkoutDTO } from "../types/workoutGenerator.types";
import { AIProvider } from "./aiProvider.service";
import { normalizeGeminiError } from "../utils/geminiError";
import { AppError } from "../errors/AppError";
import { userRepository } from "../repositories/user.repository";
import logger from "../utils/logger";

export class WorkoutGeneratorService {
  public async generateWorkout(
    userId: string,
    request: WorkoutGeneratorRequest,
    abortSignal?: AbortSignal
  ): Promise<GeneratedWorkoutDTO> {
    const user = await userRepository.findById(userId);
    if (!user) {
      throw new AppError("User not found", 404);
    }

    const context = {
      targetMuscles: request.targetMuscles,
      availableTime: request.availableTime,
      equipment: request.equipment,
      userAge: user.age,
      userGender: user.gender,
      userExperience: user.experience,
      userFitnessGoal: user.fitnessGoal,
    };

    try {
      return abortSignal
        ? await AIProvider.generateWorkoutPlan(userId, context, { abortSignal })
        : await AIProvider.generateWorkoutPlan(userId, context);
    } catch (error) {
      logger.error("AI Workout Generation failed:", { error });
      throw normalizeGeminiError(error, "AI workout generation is temporarily unavailable.");
    }
  }
}

export const workoutGeneratorService = new WorkoutGeneratorService();
