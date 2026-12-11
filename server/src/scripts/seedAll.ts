import mongoose from "mongoose";
import { env } from "../config/env";
import { runFoodSeed, FoodSeedSummary } from "./seedFoods";
import { runExerciseSeed, ExerciseSeedSummary } from "./seedExercises";
import { catalogReadinessService } from "../services/catalogReadiness.service";

export interface CatalogCliOptions {
  foods: boolean;
  exercises: boolean;
  verifyOnly: boolean;
}

export function parseCatalogCliArgs(argv: string[]): CatalogCliOptions {
  const args = new Set(argv);
  const verifyOnly = args.has("--verify-only");
  const foodsOnly = args.has("--foods-only");
  const exercisesOnly = args.has("--exercises-only");

  if (verifyOnly) {
    return { foods: false, exercises: false, verifyOnly: true };
  }

  if (foodsOnly && !exercisesOnly) {
    return { foods: true, exercises: false, verifyOnly: false };
  }

  if (exercisesOnly && !foodsOnly) {
    return { foods: false, exercises: true, verifyOnly: false };
  }

  return { foods: true, exercises: true, verifyOnly: false };
}

export async function runCatalogCli(argv: string[] = process.argv.slice(2)): Promise<number> {
  const opts = parseCatalogCliArgs(argv);
  let exitCode = 0;

  try {
    console.log("Connecting to MongoDB...");
    await mongoose.connect(env.mongoUri);
    console.log("Connected to MongoDB.");

    let foodSummary: FoodSeedSummary | undefined;
    let exerciseSummary: ExerciseSeedSummary | undefined;

    if (opts.foods) {
      foodSummary = await runFoodSeed();
    }

    if (opts.exercises) {
      exerciseSummary = await runExerciseSeed();
    }

    catalogReadinessService.invalidateCache();
    const readiness = await catalogReadinessService.getReadinessReport(true);
    console.log("Catalog Readiness Report:", JSON.stringify(readiness, null, 2));

    if (!readiness.checks.catalogs.foods.available || !readiness.checks.catalogs.exercises.available) {
      console.error("Catalog verification failed: one or more required catalogs are empty.", {
        missingCatalogs: readiness.missingCatalogs,
      });
      exitCode = 1;
    }

    if (foodSummary?.failed || exerciseSummary?.failed) {
      exitCode = 1;
    }
  } catch (error) {
    exitCode = 1;
    console.error("Catalog operation failed:", error);
  } finally {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
      console.log("Disconnected from MongoDB.");
    }
  }

  return exitCode;
}

if (require.main === module) {
  runCatalogCli().then((code) => {
    process.exit(code);
  });
}
