import WorkoutSession, { IWorkoutSession } from "../models/WorkoutSession";

export const AUDIT_THRESHOLDS = {
  SHORT_DURATION_MS: 120_000, // < 2 minutes between startedAt and completedAt
  CLUSTER_GAP_MS: 300_000, // < 5 minutes between consecutive session completion timestamps
  IMPLAUSIBLE_SETS_PER_EXERCISE: 12,
  MIN_HIGH_SETS_PLANNED_MULTIPLIER: 2,
  DEMO_NAME_PATTERN: /\b(test|demo|sample|smoke|qa|staging|tmp|temp|dummy)\b/i,
} as const;

export type AuditFindingSeverity = "info" | "warning";

export type AuditFindingCode =
  | "SHORT_DURATION"
  | "CLUSTERED_TIMESTAMPS"
  | "IMPLAUSIBLE_SET_COUNT"
  | "POTENTIAL_DEMO_NAME"
  | "PROGRESSION_WINDOW_DISTORTION";

export interface WorkoutAuditFinding {
  sessionId: string;
  workoutName: string | null;
  startedAt: string;
  completedAt: string | null;
  durationMs: number | null;
  code: AuditFindingCode;
  severity: AuditFindingSeverity;
  evidence: string;
  assumptionLimitation: string;
  impactedAnalytics: Array<
    "progressive_overload" | "readiness" | "consistency" | "personal_records" | "exercise_progress"
  >;
}

export interface WorkoutDataQualityAuditReport {
  totalCompletedSessions: number;
  flaggedSessionCount: number;
  findings: WorkoutAuditFinding[];
  analyticsImpactSummary: {
    progressiveOverload: string;
    readiness: string;
    consistencyAndStreak: string;
    personalRecords: string;
    exerciseProgress: string;
  };
  limitations: string[];
  safeFutureRecommendation: string;
}

export interface AuditableSessionInput {
  _id: { toString(): string };
  workout?: { name?: string } | string | null;
  startedAt: Date;
  completedAt?: Date | null;
  status: string;
  exercises: IWorkoutSession["exercises"];
}

export class WorkoutDataAuditService {
  /**
   * Read-only diagnostic inspection of completed workout sessions.
   * Never deletes, mutates, or auto-excludes any historical workout records.
   */
  public inspectSessions(sessions: AuditableSessionInput[]): WorkoutDataQualityAuditReport {
    const completed = sessions
      .filter((s) => s.status === "completed")
      .slice()
      .sort((a, b) => {
        const tA = (a.completedAt ?? a.startedAt).getTime();
        const tB = (b.completedAt ?? b.startedAt).getTime();
        return tA - tB;
      });

    const findings: WorkoutAuditFinding[] = [];
    const flaggedIds = new Set<string>();
    const rapidClusterExercises = new Map<string, number>();

    for (let i = 0; i < completed.length; i++) {
      const session = completed[i];
      const sessionId = session._id.toString();
      const workoutName =
        session.workout && typeof session.workout === "object" && "name" in session.workout
          ? (session.workout.name ?? null)
          : null;

      const startMs = new Date(session.startedAt).getTime();
      const endMs = session.completedAt ? new Date(session.completedAt).getTime() : null;
      const durationMs = endMs !== null && Number.isFinite(endMs - startMs) ? Math.max(0, endMs - startMs) : null;

      const totalCompletedSets = session.exercises.reduce(
        (sum, ex) => sum + ex.sets.filter((s) => s.completed).length,
        0
      );

      // 1. Suspiciously short completed duration alongside multi-set / multi-exercise logging
      if (
        durationMs !== null &&
        durationMs < AUDIT_THRESHOLDS.SHORT_DURATION_MS &&
        totalCompletedSets >= 2
      ) {
        flaggedIds.add(sessionId);
        findings.push({
          sessionId,
          workoutName,
          startedAt: new Date(session.startedAt).toISOString(),
          completedAt: session.completedAt ? new Date(session.completedAt).toISOString() : null,
          durationMs,
          code: "SHORT_DURATION",
          severity: "warning",
          evidence: `Completed ${totalCompletedSets} sets in ${Math.round(durationMs / 1000)}s (startedAt=${new Date(session.startedAt).toISOString()}, completedAt=${session.completedAt ? new Date(session.completedAt).toISOString() : "n/a"}).`,
          assumptionLimitation:
            "A user who logs all sets quickly after finishing an offline workout can legitimately exhibit a short wall-clock session duration; do not auto-exclude without user confirmation.",
          impactedAnalytics: ["progressive_overload", "readiness", "personal_records", "exercise_progress"],
        });
      }

      // 2. Clustered completion timestamps unusually close together
      if (i > 0 && endMs !== null && completed[i - 1].completedAt) {
        const prevEndMs = new Date(completed[i - 1].completedAt as Date).getTime();
        const gapMs = Math.abs(endMs - prevEndMs);
        if (gapMs <= AUDIT_THRESHOLDS.CLUSTER_GAP_MS) {
          flaggedIds.add(sessionId);
          findings.push({
            sessionId,
            workoutName,
            startedAt: new Date(session.startedAt).toISOString(),
            completedAt: session.completedAt ? new Date(session.completedAt).toISOString() : null,
            durationMs,
            code: "CLUSTERED_TIMESTAMPS",
            severity: "warning",
            evidence: `Completed ${Math.round(gapMs / 1000)}s after previous completed session (${completed[i - 1]._id.toString()}).`,
            assumptionLimitation:
              "Consecutive back-to-back completions on the same timestamp cluster may indicate automated QA/seeding runs or split-session logging.",
            impactedAnalytics: ["progressive_overload", "readiness", "exercise_progress"],
          });

          for (const ex of session.exercises) {
            const key = ex.exerciseName.trim().toLowerCase();
            rapidClusterExercises.set(key, (rapidClusterExercises.get(key) ?? 0) + 1);
          }
        }
      }

      // 3. Implausible set counts
      for (const ex of session.exercises) {
        const exCompletedSets = ex.sets.filter((s) => s.completed).length;
        const planned = Math.max(1, ex.plannedSets || 1);
        if (
          exCompletedSets > AUDIT_THRESHOLDS.IMPLAUSIBLE_SETS_PER_EXERCISE &&
          exCompletedSets >= planned * AUDIT_THRESHOLDS.MIN_HIGH_SETS_PLANNED_MULTIPLIER
        ) {
          flaggedIds.add(sessionId);
          findings.push({
            sessionId,
            workoutName,
            startedAt: new Date(session.startedAt).toISOString(),
            completedAt: session.completedAt ? new Date(session.completedAt).toISOString() : null,
            durationMs,
            code: "IMPLAUSIBLE_SET_COUNT",
            severity: "warning",
            evidence: `Exercise "${ex.exerciseName}" logged ${exCompletedSets} completed sets vs ${planned} planned sets.`,
            assumptionLimitation:
              "High-volume drop-set or marathon sessions can exist, so high set count alone is only an anomaly indicator.",
            impactedAnalytics: ["readiness", "personal_records", "exercise_progress"],
          });
        }
      }

      // 4. Potential demo/test workout names
      if (workoutName && AUDIT_THRESHOLDS.DEMO_NAME_PATTERN.test(workoutName)) {
        flaggedIds.add(sessionId);
        findings.push({
          sessionId,
          workoutName,
          startedAt: new Date(session.startedAt).toISOString(),
          completedAt: session.completedAt ? new Date(session.completedAt).toISOString() : null,
          durationMs,
          code: "POTENTIAL_DEMO_NAME",
          severity: "info",
          evidence: `Workout name "${workoutName}" matches a test/demo keyword pattern.`,
          assumptionLimitation:
            "Users may name legitimate personal workouts with words like 'test'; workout titles alone never prove a record is synthetic.",
          impactedAnalytics: ["progressive_overload", "readiness", "consistency", "personal_records", "exercise_progress"],
        });
      }
    }

    // 5. Identify progression window displacement (>= 2 clustered completions for the same exercise push prior sessions out of limit=5 window)
    for (const [exerciseName, clusteredCount] of rapidClusterExercises.entries()) {
      if (clusteredCount >= 2) {
        findings.push({
          sessionId: "aggregate",
          workoutName: null,
          startedAt: new Date(0).toISOString(),
          completedAt: null,
          durationMs: null,
          code: "PROGRESSION_WINDOW_DISTORTION",
          severity: "warning",
          evidence: `${clusteredCount + 1} clustered sessions include "${exerciseName}", which can displace real sessions out of ProgressionService's 5-session lookback window.`,
          assumptionLimitation:
            "Assumes back-to-back sessions on the same day represent duplicate/test logging rather than multiple intentional feeder sessions.",
          impactedAnalytics: ["progressive_overload", "exercise_progress"],
        });
      }
    }

    return {
      totalCompletedSessions: completed.length,
      flaggedSessionCount: flaggedIds.size,
      findings,
      analyticsImpactSummary: {
        progressiveOverload:
          "ProgressionService queries the latest 5 completed sessions by startedAt; rapid test runs displace real history and alter plateau/e1RM recommendations.",
        readiness:
          "AnalyticsService sums recency-weighted load over the last 7-14 days across completed sessions; duplicate or high-set test runs inflate fatigue and depress scores.",
        consistencyAndStreak:
          "Streak calculations deduplicate calendar days, so same-day duplicates do not inflate streak length, though totalWorkouts/workoutsThisWeek counts increase.",
        personalRecords:
          "Aggregate PR lookups inspect all completed sessions without sanity caps; outlier weights/reps or inflated volumes set unreachable PR baselines.",
        exerciseProgress:
          "ExerciseProgress returns the last 10 completed sessions chronologically; test sessions add noisy chart points and inflate cumulative volume.",
      },
      limitations: [
        "WorkoutSession schema currently has no explicit isDemo, source, or excludeFromAnalytics flag, so deterministic heuristics cannot definitively separate genuine short workouts or post-hoc batch logging from test/demo records.",
      ],
      safeFutureRecommendation:
        "Add an optional user-controlled excludeFromAnalytics (default false) boolean and UI toggle in Session Details so users can exclude test runs without deleting records or guessing based on workout duration.",
    };
  }

  public async auditUserSessions(userId: string): Promise<WorkoutDataQualityAuditReport> {
    const sessions = await WorkoutSession.find({
      user: userId,
      status: "completed",
    })
      .populate("workout", "name")
      .lean();

    return this.inspectSessions(sessions as unknown as AuditableSessionInput[]);
  }
}

export const workoutDataAuditService = new WorkoutDataAuditService();
export default workoutDataAuditService;
