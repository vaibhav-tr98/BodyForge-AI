import type { Request, Response, NextFunction } from "express";
import { updateSession } from "./workoutSession.controller";
import { workoutSessionService } from "../services/workoutSession.service";
import { AppError } from "../errors/AppError";

jest.mock("../services/workoutSession.service");

const mockService = workoutSessionService as jest.Mocked<typeof workoutSessionService>;

function createMockRes() {
  const res = {
    status: jest.fn().mockReturnThis(),
    json: jest.fn().mockReturnThis(),
  } as unknown as Response;
  return res;
}

describe("workoutSession.controller — updateSession executionOrder", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("forwards executionOrder updates to the service and returns the updated session", async () => {
    const updatedPayload = {
      id: "sess-1",
      workout: "w-1",
      startedAt: new Date("2026-12-24T08:00:00.000Z"),
      status: "active" as const,
      updatedAt: new Date("2026-12-24T08:05:00.000Z"),
      exercises: [
        { exerciseName: "Bench Press", plannedSets: 3, plannedReps: 8, executionOrder: 2, sets: [] },
        { exerciseName: "Cable Fly", plannedSets: 3, plannedReps: 12, executionOrder: 1, sets: [] },
      ],
    };
    mockService.updateSession.mockResolvedValue(updatedPayload);

    const req = {
      authenticatedUserId: "user-1",
      params: { id: "sess-1" },
      body: {
        exercises: updatedPayload.exercises,
        expectedUpdatedAt: "2026-12-24T08:00:00.000Z",
      },
    } as unknown as Request;
    const res = createMockRes();
    const next = jest.fn() as NextFunction;

    await updateSession(req, res, next);

    expect(mockService.updateSession).toHaveBeenCalledWith("sess-1", "user-1", req.body);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({
      success: true,
      data: { session: updatedPayload },
    });
    expect(next).not.toHaveBeenCalled();
  });

  it("rejects unauthenticated update requests with 401", async () => {
    const req = {
      params: { id: "sess-1" },
      body: { exercises: [] },
    } as unknown as Request;
    const res = createMockRes();
    const next = jest.fn() as NextFunction;

    await updateSession(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(mockService.updateSession).not.toHaveBeenCalled();
  });

  it("forwards AppError (such as 409 concurrency conflict) to next()", async () => {
    const conflict = new AppError("Concurrency conflict", 409, true, "ERR_CONCURRENCY_CONFLICT");
    mockService.updateSession.mockRejectedValue(conflict);

    const req = {
      authenticatedUserId: "user-1",
      params: { id: "sess-1" },
      body: { exercises: [] },
    } as unknown as Request;
    const res = createMockRes();
    const next = jest.fn() as NextFunction;

    await updateSession(req, res, next);

    expect(next).toHaveBeenCalledWith(conflict);
  });
});
