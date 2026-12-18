import express, { Request, Response } from "express";
import cors from "cors";
import helmet from "helmet";
import { apiLimiter } from "./middleware/rateLimit.middleware";
import { env } from "./config/env";
import authRoutes from "./routes/auth.routes";
import userRoutes from "./routes/user.routes";
import workoutRoutes from "./routes/workout.routes";
import exerciseRoutes from "./routes/exercise.routes";
import activityRoutes from "./routes/activity.routes";
import activitySessionRoutes from "./routes/activitySession.routes";
import workoutSessionRoutes from "./routes/workoutSession.routes";
import progressionRoutes from "./routes/progression.routes";
import analyticsRoutes from "./routes/analytics.routes";
import nutritionRoutes from "./routes/nutrition.routes";
import progressRoutes from "./routes/progress.routes";
import programRoutes from "./routes/program.routes";
import conversationRoutes from "./routes/conversation.routes";
import uploadRoutes from "./routes/upload.routes";
import { errorMiddleware } from "./middleware/error.middleware";
import { catalogReadinessService } from "./services/catalogReadiness.service";
const app = express();

app.set("trust proxy", 1);

// Security headers
app.use(helmet());

// Middleware
// Explicit exact WebView origins emitted by Capacitor native apps (Android https scheme, iOS custom scheme).
export const TRUSTED_CAPACITOR_NATIVE_ORIGINS = [
  "https://localhost",
  "capacitor://localhost",
] as const;
const PRODUCTION_FRONTEND_ORIGIN = "https://body-forge-ai-eight.vercel.app";
// Narrow structural boundary for BodyForge Vercel preview origins (HTTPS only, single preview slug label).
const BODYFORGE_PREVIEW_ORIGIN_REGEX =
  /^https:\/\/body-forge-[a-zA-Z0-9-]+-vaibhav-tripathi-s-projects\.vercel\.app$/;
const PREVIEW_PREFIX_LITERAL = "body-forge-";
const PREVIEW_SUFFIX_LITERAL = "-vaibhav-tripathi-s-projects\\.vercel\\.app$";
const MAX_PREVIEW_PATTERN_LENGTH = 200;

const isDevOrTest = env.nodeEnv === "development" || env.nodeEnv === "test";
const allowedOriginSet = new Set<string>([
  ...TRUSTED_CAPACITOR_NATIVE_ORIGINS,
  ...(isDevOrTest
    ? [
        "http://localhost:5173",
        "http://localhost:5174",
        "http://localhost:5175",
      ]
    : []),
]);

// Only implicitly allow the production Vercel origin in production (and test compatibility),
// never in staging where CLIENT_URL must explicitly declare the staging frontend origin.
if (env.nodeEnv === "production" || env.nodeEnv === "test") {
  allowedOriginSet.add(PRODUCTION_FRONTEND_ORIGIN);
}

if (env.clientUrl) {
  allowedOriginSet.add(env.clientUrl.replace(/\/+$/, ""));
}

export const compilePreviewOriginRegex = (pattern: string | undefined): RegExp | null => {
  if (!pattern) {
    return null;
  }
  const trimmed = pattern.trim();
  if (!trimmed || trimmed.length > MAX_PREVIEW_PATTERN_LENGTH) {
    return null;
  }

  let afterScheme: string | null = null;
  if (trimmed.startsWith("^https:\\/\\/")) {
    afterScheme = trimmed.slice("^https:\\/\\/".length);
  } else if (trimmed.startsWith("^https://")) {
    afterScheme = trimmed.slice("^https://".length);
  }
  if (!afterScheme) {
    return null;
  }

  if (!afterScheme.startsWith(PREVIEW_PREFIX_LITERAL) || !afterScheme.endsWith(PREVIEW_SUFFIX_LITERAL)) {
    return null;
  }

  const slugPattern = afterScheme.slice(
    PREVIEW_PREFIX_LITERAL.length,
    afterScheme.length - PREVIEW_SUFFIX_LITERAL.length
  );
  // Require a non-empty slug pattern free of dots, groups, alternations, or escapes
  if (!slugPattern || /[().|\\^]/.test(slugPattern)) {
    return null;
  }

  try {
    return new RegExp(trimmed);
  } catch {
    return null;
  }
};

const previewOriginRegex = compilePreviewOriginRegex(env.vercelPreviewOriginPattern);

const isValidPreviewOriginStructure = (origin: string): boolean => {
  if (!origin.startsWith("https://") || origin.length > 261) {
    return false;
  }
  try {
    const parsed = new URL(origin);
    if (
      parsed.origin !== origin ||
      parsed.protocol !== "https:" ||
      parsed.port !== "" ||
      parsed.username !== "" ||
      parsed.password !== "" ||
      parsed.pathname !== "/" ||
      parsed.search !== "" ||
      parsed.hash !== ""
    ) {
      return false;
    }
  } catch {
    return false;
  }
  return BODYFORGE_PREVIEW_ORIGIN_REGEX.test(origin);
};

const isAllowedOrigin = (origin: string | undefined): boolean => {
  // Allow server-to-server / tools without origin
  if (!origin) {
    return true;
  }

  if (allowedOriginSet.has(origin)) {
    return true;
  }

  // BodyForge trusted preview pattern (HTTPS only, anchored, project-scoped hostname)
  if (
    previewOriginRegex &&
    isValidPreviewOriginStructure(origin) &&
    previewOriginRegex.test(origin)
  ) {
    return true;
  }

  // Also allow any localhost port in development/test just in case
  if (isDevOrTest && /^https?:\/\/localhost:\d+$/.test(origin)) {
    return true;
  }

  return false;
};

app.use(cors({
  origin: (origin, callback) => {
    if (isAllowedOrigin(origin)) {
      callback(null, true);
    } else {
      // Return false to omit CORS headers instead of throwing an Error that causes a 500
      callback(null, false);
    }
  },
  credentials: true
}));

app.use(express.json({ limit: "1mb" }));

// Apply general rate limit to all /api routes
app.use("/api", apiLimiter);

// Routes
app.use("/api/auth", authRoutes);
app.use("/api/users", userRoutes);
app.use("/api/workouts", workoutRoutes);
app.use("/api/exercises", exerciseRoutes);
app.use("/api/activities", activityRoutes);
app.use("/api/activity-sessions", activitySessionRoutes);
app.use("/api/workout-sessions", workoutSessionRoutes);
app.use("/api/progression", progressionRoutes);
app.use("/api/analytics", analyticsRoutes);
app.use("/api/nutrition", nutritionRoutes);
app.use("/api/progress", progressRoutes);
app.use("/api/programs", programRoutes);
app.use("/api/conversations", conversationRoutes);
app.use("/api/upload", uploadRoutes);

// Health Check Route
app.get("/ready", async (_req, res) => {
  const report = await catalogReadinessService.getReadinessReport();
  res.status(report.success ? 200 : 503).json(report);
});

app.get("/health", (req, res) => {
  res.status(200).json({ success: true, status: "ok" });
});

app.get("/", (_req: Request, res: Response) => {
  res.status(200).json({
    success: true,
    message: "Welcome to BodyForge AI API",
  });
});

// 404 Handler
app.use((req: Request, res: Response) => {
  res.status(404).json({
    success: false,
    message: "Route not found"
  });
});

app.use(errorMiddleware);

export default app;
