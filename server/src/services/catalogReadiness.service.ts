import mongoose from "mongoose";
import Food from "../models/Food";
import Exercise from "../models/Exercise";
import logger from "../utils/logger";

export interface CatalogStatus {
  available: boolean;
  count: number | null;
  status: "ready" | "empty" | "unknown";
}

export interface ReadinessReport {
  success: boolean;
  status: "ready" | "degraded" | "unavailable";
  checks: {
    mongodb: {
      connected: boolean;
      state: string;
    };
    catalogs: {
      foods: CatalogStatus;
      exercises: CatalogStatus;
    };
  };
  missingCatalogs?: Array<"foods" | "exercises">;
  remediation?: string;
}

const READY_CACHE_TTL_MS = 60_000;
const DEGRADED_CACHE_TTL_MS = 5_000;
const QUERY_TIMEOUT_MS = 2_000;

const READY_STATE_LABELS: Record<number, string> = {
  0: "disconnected",
  1: "connected",
  2: "connecting",
  3: "disconnecting",
};

interface CachedCatalogSnapshot {
  foodsCount: number;
  exercisesCount: number;
  expiresAt: number;
}

class CatalogReadinessService {
  private cache: CachedCatalogSnapshot | null = null;
  private inFlightProbe: Promise<CachedCatalogSnapshot> | null = null;

  public invalidateCache(): void {
    this.cache = null;
  }

  public getMongoReadyState(): number {
    return mongoose.connection.readyState;
  }

  private async queryCollectionCount(model: {
    estimatedDocumentCount: (options?: { maxTimeMS?: number }) => Promise<number>;
    countDocuments: (filter?: object, options?: { limit?: number }) => { exec?: () => Promise<number> } | Promise<number>;
  }): Promise<number> {
    try {
      const est = await model.estimatedDocumentCount({ maxTimeMS: QUERY_TIMEOUT_MS });
      if (typeof est === "number" && Number.isFinite(est)) {
        return est;
      }
    } catch {
      // Fallback to bounded countDocuments below
    }

    const res = model.countDocuments({}, { limit: 1 });
    if (res && typeof (res as { exec?: () => Promise<number> }).exec === "function") {
      return await (res as { exec: () => Promise<number> }).exec();
    }
    return await (res as Promise<number>);
  }

  private async fetchCatalogSnapshot(forceRefresh = false): Promise<CachedCatalogSnapshot> {
    const now = Date.now();
    if (!forceRefresh && this.cache && now < this.cache.expiresAt) {
      return this.cache;
    }

    if (this.inFlightProbe) {
      return this.inFlightProbe;
    }

    this.inFlightProbe = (async () => {
      const [foodsCount, exercisesCount] = await Promise.all([
        this.queryCollectionCount(Food as any),
        this.queryCollectionCount(Exercise as any),
      ]);

      const bothReady = foodsCount > 0 && exercisesCount > 0;
      const ttl = bothReady ? READY_CACHE_TTL_MS : DEGRADED_CACHE_TTL_MS;
      const snapshot: CachedCatalogSnapshot = {
        foodsCount,
        exercisesCount,
        expiresAt: Date.now() + ttl,
      };
      this.cache = snapshot;
      return snapshot;
    })().finally(() => {
      this.inFlightProbe = null;
    });

    return this.inFlightProbe;
  }

  /**
   * Returns whether the Food catalog has at least one document when MongoDB is connected.
   * Returns `null` if MongoDB is disconnected (so mocked unit tests without a DB connection
   * continue to behave normally while live unseeded DBs fail fast before AI calls).
   */
  public async isFoodCatalogAvailable(): Promise<boolean | null> {
    if (this.getMongoReadyState() !== 1) {
      return null;
    }

    try {
      const snapshot = await this.fetchCatalogSnapshot();
      return snapshot.foodsCount > 0;
    } catch (error) {
      logger.warn("Failed to probe Food catalog readiness", {
        error: error instanceof Error ? error.message : String(error),
      });
      return null;
    }
  }

  public async getReadinessReport(forceRefresh = false): Promise<ReadinessReport> {
    const readyState = this.getMongoReadyState();
    const stateLabel = READY_STATE_LABELS[readyState] ?? "unknown";

    if (readyState !== 1) {
      return {
        success: false,
        status: "unavailable",
        checks: {
          mongodb: {
            connected: false,
            state: stateLabel,
          },
          catalogs: {
            foods: { available: false, count: null, status: "unknown" },
            exercises: { available: false, count: null, status: "unknown" },
          },
        },
        remediation: "Verify MongoDB connectivity and wait for database connection initialization.",
      };
    }

    try {
      const snapshot = await this.fetchCatalogSnapshot(forceRefresh);
      const foodsReady = snapshot.foodsCount > 0;
      const exercisesReady = snapshot.exercisesCount > 0;
      const missingCatalogs: Array<"foods" | "exercises"> = [];
      if (!foodsReady) missingCatalogs.push("foods");
      if (!exercisesReady) missingCatalogs.push("exercises");

      const allReady = missingCatalogs.length === 0;

      return {
        success: allReady,
        status: allReady ? "ready" : "degraded",
        checks: {
          mongodb: {
            connected: true,
            state: "connected",
          },
          catalogs: {
            foods: {
              available: foodsReady,
              count: snapshot.foodsCount,
              status: foodsReady ? "ready" : "empty",
            },
            exercises: {
              available: exercisesReady,
              count: snapshot.exercisesCount,
              status: exercisesReady ? "ready" : "empty",
            },
          },
        },
        ...(allReady
          ? {}
          : {
              missingCatalogs,
              remediation:
                "Populate missing reference catalogs by running: npm run seed:all:prod (or node dist/scripts/seedFoods.js / node dist/scripts/seedExercises.js).",
            }),
      };
    } catch (error) {
      logger.error("Readiness catalog probe failed", {
        error: error instanceof Error ? error.message : String(error),
      });
      return {
        success: false,
        status: "degraded",
        checks: {
          mongodb: {
            connected: true,
            state: "connected",
          },
          catalogs: {
            foods: { available: false, count: null, status: "unknown" },
            exercises: { available: false, count: null, status: "unknown" },
          },
        },
        remediation: "Database catalog check failed; verify database permissions and indexes.",
      };
    }
  }
}

export const catalogReadinessService = new CatalogReadinessService();
