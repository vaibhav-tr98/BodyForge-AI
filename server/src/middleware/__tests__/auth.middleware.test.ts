import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { authenticate } from "../auth.middleware";
import { generateToken } from "../../utils/generateToken";
import { env } from "../../config/env";

describe("Auth Middleware & JWT Pinning", () => {
  let req: Partial<Request>;
  let res: Partial<Response>;
  let next: jest.Mock<NextFunction>;

  beforeEach(() => {
    req = { headers: {} };
    res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
    };
    next = jest.fn();
  });

  it("returns 401 when Authorization header is missing", () => {
    authenticate(req as Request, res as Response, next);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it("authenticates a valid HS256 token produced by generateToken", () => {
    const token = generateToken("user-123");
    const decodedHeader = JSON.parse(
      Buffer.from(token.split(".")[0], "base64url").toString("utf8")
    );
    expect(decodedHeader.alg).toBe("HS256");

    req.headers = { authorization: `Bearer ${token}` };
    authenticate(req as Request, res as Response, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(req.authenticatedUserId).toBe("user-123");
  });

  it("rejects tokens signed with non-pinned HS512 algorithm", () => {
    const token = jwt.sign({ id: "user-123" }, env.jwtSecret, {
      algorithm: "HS512",
      expiresIn: "1h",
    });

    req.headers = { authorization: `Bearer ${token}` };
    authenticate(req as Request, res as Response, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it("rejects unsigned alg:none tokens", () => {
    const header = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url");
    const payload = Buffer.from(JSON.stringify({ id: "user-123" })).toString("base64url");
    const unsignedToken = `${header}.${payload}.`;

    req.headers = { authorization: `Bearer ${unsignedToken}` };
    authenticate(req as Request, res as Response, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });
});
