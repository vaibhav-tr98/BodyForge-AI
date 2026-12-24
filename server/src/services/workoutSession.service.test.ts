import mongoose from "mongoose";
import { workoutSessionService } from "./workoutSession.service";
import { workoutSessionRepository } from "../repositories/workoutSession.repository";
import { workoutRepository } from "../repositories/workout.repository";
import { progressionService } from "./progression.service";
import { analyticsService } from "./analytics.service";
import { programService } from "./program.service";

jest.mock("./progression.service");
jest.mock("../repositories/workout.repository");
jest.mock("../repositories/workoutSession.repository");
jest.mock("./analytics.service");
jest.mock("./program.service");

const mockSessionRepo = workoutSessionRepository as jest.Mocked<typeof workoutSessionRepository>;
const mockWorkoutRepo = workoutRepository as jest.Mocked<typeof workoutRepository>;
const mockProgressionService = progressionService as jest.Mocked<typeof progressionService>;

describe("WorkoutSessionService - Adaptive Session Loading", () => {
  const userId = new mongoose.Types.ObjectId().toHexString();
  const workoutId = new mongoose.Types.ObjectId().toHexString();

  const mockWorkout = {
    _id: workoutId,
    name: "Full Body",
    exercises: [
      {
        name: "Squat",
        sets: 3,
        reps: 10,
        weight: 60,
      },
      {
        name: "Push Up",
        sets: 3,
        reps: 15,
        weight: 0,
      }
    ],
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockSessionRepo.findActiveSession.mockResolvedValue(null);
    mockWorkoutRepo.findByIdAndUser.mockResolvedValue(mockWorkout as any);
    mockSessionRepo.createSession.mockImplementation(async (uid, sessionData) => {
      return {
        _id: new mongoose.Types.ObjectId(),
        ...sessionData,
        workout: mockWorkout,
      } as any;
    });
  });

  it("regression: rejects starting a session with 400 AppError when an active session already exists", async () => {
    mockSessionRepo.findActiveSession.mockResolvedValue({
      _id: new mongoose.Types.ObjectId(),
      workout: mockWorkout,
      status: "active",
    } as any);

    await expect(workoutSessionService.startSession(userId, workoutId))
      .rejects
      .toMatchObject({
        message: "You already have an active workout session",
        statusCode: 400,
      });
  });

  it("1. First-ever workout (no history) - template prescription is preserved", async () => {
    mockProgressionService.getRecommendation.mockResolvedValue({
      recommendation: null,
    } as any);

    const result = await workoutSessionService.startSession(userId, workoutId);

    expect(result.exercises[0].plannedWeight).toBe(60);
    expect(result.exercises[0].plannedReps).toBe(10);
    expect(result.exercises[1].plannedWeight).toBe(0);
    expect(result.exercises[1].plannedReps).toBe(15);
  });

  it("2/3/4. Valid progression recommendation - new session receives recommended weight/reps", async () => {
    mockProgressionService.getRecommendation.mockImplementation(async (uid, exName) => {
      if (exName === "Squat") {
        return {
          recommendation: { weight: 62.5, sets: 3, minReps: 8, maxReps: 12 },
        } as any;
      }
      return { recommendation: null } as any;
    });

    const result = await workoutSessionService.startSession(userId, workoutId);

    expect(result.exercises[0].plannedWeight).toBe(62.5);
    expect(result.exercises[0].plannedReps).toBe(12); // maxReps is mapped to plannedReps
    
    // Unchanged fallback
    expect(result.exercises[1].plannedWeight).toBe(0);
    expect(result.exercises[1].plannedReps).toBe(15);
  });

  it("5. Progression recommends maintaining", async () => {
    mockProgressionService.getRecommendation.mockImplementation(async (uid, exName) => {
      if (exName === "Squat") {
        return {
          recommendation: { weight: 60, sets: 3, minReps: 8, maxReps: 12 },
        } as any;
      }
      return { recommendation: null } as any;
    });

    const result = await workoutSessionService.startSession(userId, workoutId);

    expect(result.exercises[0].plannedWeight).toBe(60);
    expect(result.exercises[0].plannedReps).toBe(12);
  });

  it("6. Progression recommends reducing", async () => {
    mockProgressionService.getRecommendation.mockImplementation(async (uid, exName) => {
      if (exName === "Squat") {
        return {
          recommendation: { weight: 50, sets: 3, minReps: 8, maxReps: 12 },
        } as any;
      }
      return { recommendation: null } as any;
    });

    const result = await workoutSessionService.startSession(userId, workoutId);

    expect(result.exercises[0].plannedWeight).toBe(50);
  });

  it("7. Template immutability - starting session does not modify Workout template", async () => {
    mockProgressionService.getRecommendation.mockResolvedValue({
      recommendation: { weight: 100, sets: 3, minReps: 5, maxReps: 5 },
    } as any);

    await workoutSessionService.startSession(userId, workoutId);

    // The original mockWorkout object should NOT be mutated
    expect(mockWorkout.exercises[0].weight).toBe(60);
    expect(mockWorkout.exercises[0].reps).toBe(10);
  });

  it("10. Missing historical exercise (recommendation null) - template prescription remains unchanged", async () => {
    mockProgressionService.getRecommendation.mockResolvedValue({
      recommendation: null,
    } as any);

    const result = await workoutSessionService.startSession(userId, workoutId);

    expect(result.exercises[0].plannedWeight).toBe(60);
    expect(result.exercises[1].plannedWeight).toBe(0);
  });

  it("11/16. Error handling - unexpected progression failure propagates and does NOT swallow the error", async () => {
    mockProgressionService.getRecommendation.mockRejectedValue(new Error("Database offline"));

    await expect(workoutSessionService.startSession(userId, workoutId)).rejects.toThrow("Database offline");
  });

  it("14. Decimal weights - values remain correct", async () => {
    mockProgressionService.getRecommendation.mockResolvedValue({
      recommendation: { weight: 67.5, sets: 3, minReps: 8, maxReps: 10 },
    } as any);

    const result = await workoutSessionService.startSession(userId, workoutId);

    expect(result.exercises[0].plannedWeight).toBe(67.5);
  });

  describe("Phase 4: Progression Insight Snapshot Tests", () => {
    it("1. Recommendation produces progressionInsight", async () => {
      mockProgressionService.getRecommendation.mockResolvedValue({
        reason: "Target increased.",
        latestPerformance: { weight: 60, totalReps: 24, setsCompleted: 3 },
        recommendation: { weight: 62.5, sets: 3, minReps: 8, maxReps: 12 },
      } as any);

      const result = await workoutSessionService.startSession(userId, workoutId);
      expect(result.exercises[0].progressionInsight).toBeDefined();
    });

    it("2. progressionInsight.reason matches ProgressionService response", async () => {
      const reason = "You reached the top of your rep range last session, so your target increased.";
      mockProgressionService.getRecommendation.mockResolvedValue({
        reason,
        latestPerformance: { weight: 60, totalReps: 24, setsCompleted: 3 },
        recommendation: { weight: 62.5, sets: 3, minReps: 8, maxReps: 12 },
      } as any);

      const result = await workoutSessionService.startSession(userId, workoutId);
      expect(result.exercises[0].progressionInsight?.reason).toBe(reason);
    });

    it("3 & 4. previousWeight and previousReps are stored correctly", async () => {
      mockProgressionService.getRecommendation.mockResolvedValue({
        reason: "Maintain weight.",
        latestPerformance: { weight: 60, totalReps: 20, setsCompleted: 3 },
        recommendation: { weight: 60, sets: 3, minReps: 8, maxReps: 12 },
      } as any);

      const result = await workoutSessionService.startSession(userId, workoutId);
      expect(result.exercises[0].progressionInsight?.previousWeight).toBe(60);
      expect(result.exercises[0].progressionInsight?.previousReps).toBe(20);
    });

    it("5 & 6. No-history (recommendation === null) does not fabricate previous values", async () => {
      mockProgressionService.getRecommendation.mockResolvedValue({
        reason: "No previous performance data for this exercise yet.",
        latestPerformance: null,
        recommendation: null,
      } as any);

      const result = await workoutSessionService.startSession(userId, workoutId);
      // progressionInsight should be undefined if recommendation is null
      expect(result.exercises[0].progressionInsight).toBeUndefined();
    });

    it("9 & 10. getSessionById and getActiveSession return progressionInsight", async () => {
      const insight = { reason: "Insightful reason", previousWeight: 100, previousReps: 15 };
      mockSessionRepo.findByIdAndUser.mockResolvedValue({
        _id: new mongoose.Types.ObjectId(),
        workout: mockWorkout,
        exercises: [{ exerciseName: "Squat", plannedSets: 3, plannedReps: 10, progressionInsight: insight, sets: [] }]
      } as any);
      
      const sessionById = await workoutSessionService.getSessionById("fake-id", userId);
      expect(sessionById.exercises[0].progressionInsight).toEqual(insight);

      mockSessionRepo.findActiveSession.mockResolvedValue({
        _id: new mongoose.Types.ObjectId(),
        workout: mockWorkout,
        exercises: [{ exerciseName: "Squat", plannedSets: 3, plannedReps: 10, progressionInsight: insight, sets: [] }]
      } as any);
      const activeSession = await workoutSessionService.getActiveSession(userId);
      expect(activeSession?.exercises[0].progressionInsight).toEqual(insight);
    });

    it("12. Multiple exercises receive independent insight data", async () => {
      mockProgressionService.getRecommendation.mockImplementation(async (uid, exName) => {
        if (exName === "Squat") {
          return {
            reason: "Squat Reason",
            latestPerformance: { weight: 100, totalReps: 20 },
            recommendation: { weight: 105, sets: 3, minReps: 8, maxReps: 10 },
          } as any;
        } else if (exName === "Push Up") {
          return {
            reason: "Push Up Reason",
            latestPerformance: { weight: 0, totalReps: 45 },
            recommendation: { weight: 0, sets: 3, minReps: 15, maxReps: 20 },
          } as any;
        }
        return { recommendation: null } as any;
      });

      const result = await workoutSessionService.startSession(userId, workoutId);
      expect(result.exercises[0].progressionInsight?.reason).toBe("Squat Reason");
      expect(result.exercises[0].progressionInsight?.previousWeight).toBe(100);
      
      expect(result.exercises[1].progressionInsight?.reason).toBe("Push Up Reason");
      expect(result.exercises[1].progressionInsight?.previousWeight).toBe(0);
    });

    it("13. startSession attaches previousSets and previousTotalReps while preserving aggregate previousReps", async () => {
      const previousSets = [
        { setNumber: 1, weight: 20.5, reps: 15 },
        { setNumber: 2, weight: 20.5, reps: 12 },
        { setNumber: 3, weight: 20.5, reps: 9 },
      ];
      mockProgressionService.getRecommendation.mockImplementation(async (_uid, exName) => {
        if (exName === "Squat") {
          return {
            reason: "Maintain 20.5 kg and increase total reps.",
            latestPerformance: {
              weight: 20.5,
              totalReps: 36,
              setsCompleted: 3,
              sets: previousSets,
            },
            recommendation: { weight: 20.5, sets: 3, minReps: 8, maxReps: 12 },
          } as any;
        }
        return {
          reason: "Great progress on reps.",
          latestPerformance: {
            weight: 0,
            totalReps: 40,
            setsCompleted: 3,
            sets: [
              { setNumber: 1, weight: 0, reps: 15 },
              { setNumber: 2, weight: 0, reps: 13 },
              { setNumber: 3, weight: 0, reps: 12 },
            ],
          },
          recommendation: { weight: 0, sets: 3, minReps: 15, maxReps: 20 },
        } as any;
      });

      const result = await workoutSessionService.startSession(userId, workoutId);
      expect(result.exercises[0].progressionInsight).toEqual({
        reason: "Maintain 20.5 kg and increase total reps.",
        previousWeight: 20.5,
        previousReps: 36,
        previousTotalReps: 36,
        previousSets,
      });
      expect(result.exercises[1].progressionInsight?.previousSets).toEqual([
        { setNumber: 1, weight: 0, reps: 15 },
        { setNumber: 2, weight: 0, reps: 13 },
        { setNumber: 3, weight: 0, reps: 12 },
      ]);
    });

    it("14. safe API response retains previousSets and keeps historical sessions without previousSets readable", async () => {
      const legacyInsight = { reason: "Legacy insight", previousWeight: 80, previousReps: 30 };
      const perSetInsight = {
        reason: "Modern insight",
        previousWeight: 20.5,
        previousReps: 36,
        previousTotalReps: 36,
        previousSets: [
          { setNumber: 1, weight: 20.5, reps: 15, _id: "mongo-subdoc-id" },
          { setNumber: 2, weight: 20.5, reps: 12, _id: "mongo-subdoc-id-2" },
        ],
      };

      mockSessionRepo.findByIdAndUser.mockResolvedValue({
        _id: new mongoose.Types.ObjectId(),
        workout: mockWorkout,
        startedAt: new Date(),
        status: "active",
        updatedAt: new Date(),
        exercises: [
          { exerciseName: "Squat", plannedSets: 3, plannedReps: 10, progressionInsight: perSetInsight, sets: [] },
          { exerciseName: "Push Up", plannedSets: 3, plannedReps: 15, progressionInsight: legacyInsight, sets: [] },
        ],
      } as any);

      const session = await workoutSessionService.getSessionById("session-1", userId);
      expect(session.exercises[0].progressionInsight).toEqual({
        reason: "Modern insight",
        previousWeight: 20.5,
        previousReps: 36,
        previousTotalReps: 36,
        previousSets: [
          { setNumber: 1, weight: 20.5, reps: 15 },
          { setNumber: 2, weight: 20.5, reps: 12 },
        ],
      });
      expect(session.exercises[1].progressionInsight).toEqual(legacyInsight);
      expect(session.exercises[1].progressionInsight?.previousSets).toBeUndefined();
    });

    it("persists optional RIR without inventing RIR for legacy sets", async () => {
      mockProgressionService.getRecommendation.mockResolvedValue({
        exerciseName: "Squat",
        recommendation: { weight: 80, sets: 3, minReps: 8, maxReps: 10 },
        reason: "Maintain 80 kg",
        confidence: "medium",
        basedOnSessions: 2,
        latestPerformance: {
          weight: 80,
          setsCompleted: 2,
          totalReps: 18,
          sets: [
            { setNumber: 1, weight: 80, reps: 10, rir: 2 },
            { setNumber: 2, weight: 80, reps: 8 },
          ],
        },
      });

      const started = await workoutSessionService.startSession(userId, workoutId);
      expect(started.exercises[0].progressionInsight?.previousSets).toEqual([
        { setNumber: 1, weight: 80, reps: 10, rir: 2 },
        { setNumber: 2, weight: 80, reps: 8 },
      ]);

      mockSessionRepo.findByIdAndUser.mockResolvedValue({
        _id: "session-rir",
        status: "active",
      } as any);
      mockSessionRepo.updateSession.mockImplementation(async (_id, _uid, payload) => ({
        _id: "session-rir",
        workout: mockWorkout,
        startedAt: new Date(),
        updatedAt: new Date(),
        status: "active",
        exercises: payload.exercises,
      } as any));

      const updated = await workoutSessionService.updateSession("session-rir", userId, {
        exercises: [
          {
            exerciseName: "Squat",
            plannedSets: 3,
            plannedReps: 10,
            plannedWeight: 80,
            sets: [
              { setNumber: 1, weight: 80, reps: 10, completed: true, rir: 0 },
              { setNumber: 2, weight: 80, reps: 9, completed: true, rir: null as unknown as number },
              { setNumber: 3, weight: 80, reps: 8, completed: true },
            ],
          },
        ],
      });

      expect(updated.exercises[0].sets).toEqual([
        { setNumber: 1, weight: 80, reps: 10, completed: true, rir: 0 },
        { setNumber: 2, weight: 80, reps: 9, completed: true },
        { setNumber: 3, weight: 80, reps: 8, completed: true },
      ]);
      expect("rir" in updated.exercises[0].sets[1]).toBe(false);
    });

    it("leaves executionOrder undefined on startSession, persists it on updateSession, and preserves legacy compatibility", async () => {
      mockProgressionService.getRecommendation.mockResolvedValue({
        recommendation: null,
      } as any);

      const started = await workoutSessionService.startSession(userId, workoutId);
      expect(started.exercises[0].executionOrder).toBeUndefined();
      expect("executionOrder" in started.exercises[0]).toBe(false);

      mockSessionRepo.findByIdAndUser.mockResolvedValue({
        _id: "session-order",
        status: "active",
      } as any);
      mockSessionRepo.updateSession.mockImplementation(async (_id, _uid, payload) => ({
        _id: "session-order",
        workout: mockWorkout,
        startedAt: new Date(),
        updatedAt: new Date(),
        status: "active",
        exercises: payload.exercises,
      } as any));

      const updated = await workoutSessionService.updateSession("session-order", userId, {
        exercises: [
          {
            exerciseName: "Squat",
            plannedSets: 3,
            plannedReps: 10,
            executionOrder: 2,
            sets: [],
          },
          {
            exerciseName: "Push Up",
            plannedSets: 3,
            plannedReps: 15,
            executionOrder: 1,
            sets: [],
          },
          {
            exerciseName: "Plank",
            plannedSets: 3,
            plannedReps: 60,
            executionOrder: null as unknown as number,
            sets: [],
          },
        ],
      });

      expect(updated.exercises[0].executionOrder).toBe(2);
      expect(updated.exercises[1].executionOrder).toBe(1);
      expect("executionOrder" in updated.exercises[2]).toBe(false);

      mockSessionRepo.findByIdAndUser.mockResolvedValue({
        _id: "session-order",
        workout: mockWorkout,
        startedAt: new Date(),
        updatedAt: new Date(),
        status: "active",
        exercises: [
          { exerciseName: "Squat", plannedSets: 3, plannedReps: 10, executionOrder: 2, sets: [] },
          { exerciseName: "Push Up", plannedSets: 3, plannedReps: 15, sets: [] },
        ],
      } as any);

      const loaded = await workoutSessionService.getSessionById("session-order", userId);
      expect(loaded.exercises[0].executionOrder).toBe(2);
      expect("executionOrder" in loaded.exercises[1]).toBe(false);
    });
  });

  describe("Phase 8.1: Scheduled Sessions", () => {
    it("should start a scheduled session and attach program data", async () => {
      mockProgressionService.getRecommendation.mockResolvedValue({
        recommendation: null,
      } as any);

      const mockProgramService = programService as jest.Mocked<typeof programService>;
      const programId = new mongoose.Types.ObjectId().toHexString();
      mockProgramService.getTodaySchedule.mockResolvedValue({
        hasActiveProgram: true,
        programId: programId,
        currentWeek: 1,
        currentDay: 2,
        isRestDay: false,
        workout: { _id: workoutId, name: "Legs" },
      });

      const result = await workoutSessionService.startSession(userId, workoutId, {
        programId,
        programWeek: 1,
        programDay: 2
      });

      expect(mockSessionRepo.createSession).toHaveBeenCalledWith(userId, expect.objectContaining({
        programId,
        programWeek: 1,
        programDay: 2
      }));
    });

    it("should reject a scheduled session if program does not match", async () => {
      const mockProgramService = programService as jest.Mocked<typeof programService>;
      const programId = new mongoose.Types.ObjectId().toHexString();
      mockProgramService.getTodaySchedule.mockResolvedValue({
        hasActiveProgram: true,
        programId: programId,
        currentWeek: 1,
        currentDay: 3, // mismatched
        isRestDay: false,
        workout: { _id: workoutId, name: "Legs" },
      });

      await expect(workoutSessionService.startSession(userId, workoutId, {
        programId,
        programWeek: 1,
        programDay: 2
      })).rejects.toThrow("Requested schedule does not match today's schedule");
    });
  });
});
