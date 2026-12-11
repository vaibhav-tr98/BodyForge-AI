import request from "supertest";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";
import sharp from "sharp";
import app from "../../app";
import { env } from "../../config/env";
import { cloudinaryService } from "../../services/cloudinary.service";
import { AppError } from "../../errors/AppError";

// Mock Cloudinary Service
jest.mock("../../services/cloudinary.service", () => ({
  cloudinaryService: {
    uploadImage: jest.fn(),
    deleteImage: jest.fn(),
    isConfigured: jest.fn(() => true),
  },
}));

describe("Upload Routes Integration Tests (M4.2.2.2 Hardened)", () => {
  const userIdA = new mongoose.Types.ObjectId().toString();
  const userIdB = new mongoose.Types.ObjectId().toString();

  const tokenA = jwt.sign(
    { id: userIdA, email: "userA@test.com" },
    env.jwtSecret,
    { expiresIn: "1h" }
  );

  let validJpegBuffer: Buffer;

  beforeAll(async () => {
    validJpegBuffer = await sharp({
      create: {
        width: 150,
        height: 150,
        channels: 3,
        background: { r: 10, g: 100, b: 200 },
      },
    })
      .jpeg()
      .toBuffer();
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe("Authentication Requirements", () => {
    it("should return 401 when Authorization header is missing on POST /api/upload/image", async () => {
      const res = await request(app)
        .post("/api/upload/image")
        .attach("image", validJpegBuffer, "test.jpg");

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    });

    it("should return 401 when Authorization header is missing on DELETE /api/upload/image", async () => {
      const res = await request(app).delete(
        `/api/upload/image?publicId=bodyforge/users/${userIdA}/progress/sample`
      );

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    });
  });

  describe("POST /api/upload/image", () => {
    it("should return 400 when no image file is provided in the request", async () => {
      const res = await request(app)
        .post("/api/upload/image")
        .set("Authorization", `Bearer ${tokenA}`)
        .send({});

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toContain("No image file provided");
    });

    it("should return 400 when an invalid/spoofed file is uploaded", async () => {
      const fakeBuffer = Buffer.from("plain text claiming to be a jpeg");

      const res = await request(app)
        .post("/api/upload/image")
        .set("Authorization", `Bearer ${tokenA}`)
        .attach("image", fakeBuffer, "spoofed.jpg");

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toContain("Invalid image format");
    });

    it("should upload and return sanitized image data on valid submission", async () => {
      const mockCloudinaryResult = {
        url: "http://res.cloudinary.com/demo/image/upload/sample.jpg",
        secureUrl: "https://res.cloudinary.com/demo/image/upload/sample.jpg",
        publicId: `bodyforge/users/${userIdA}/progress/sample`,
        width: 150,
        height: 150,
        format: "jpeg",
        bytes: validJpegBuffer.length,
        accessType: "authenticated",
      };

      (cloudinaryService.uploadImage as jest.Mock).mockResolvedValue(
        mockCloudinaryResult
      );

      const res = await request(app)
        .post("/api/upload/image")
        .set("Authorization", `Bearer ${tokenA}`)
        .field("folder", "progress")
        .attach("image", validJpegBuffer, "progress.jpg");

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toEqual(mockCloudinaryResult);

      expect(cloudinaryService.uploadImage).toHaveBeenCalledWith(
        expect.any(Buffer),
        expect.objectContaining({
          userId: userIdA,
          folder: "progress",
        })
      );
    });

    it("never passes client-supplied accessType to cloudinaryService when folder=progress", async () => {
      const mockCloudinaryResult = {
        url: "https://res.cloudinary.com/demo/image/authenticated/s--sig--/sample.jpg",
        secureUrl: "https://res.cloudinary.com/demo/image/authenticated/s--sig--/sample.jpg",
        publicId: `bodyforge/users/${userIdA}/progress/private`,
        width: 150,
        height: 150,
        format: "jpeg",
        bytes: validJpegBuffer.length,
        accessType: "authenticated",
      };
      (cloudinaryService.uploadImage as jest.Mock).mockResolvedValue(mockCloudinaryResult);

      const res = await request(app)
        .post("/api/upload/image")
        .set("Authorization", `Bearer ${tokenA}`)
        .field("folder", "progress")
        .field("accessType", "upload")
        .attach("image", validJpegBuffer, "progress.jpg");

      expect(res.status).toBe(200);
      const callOptions = (cloudinaryService.uploadImage as jest.Mock).mock.calls[0][1];
      expect(callOptions.accessType).toBeUndefined();
    });
  });

  describe("Standardized Deletion: DELETE /api/upload/image?publicId=...", () => {
    it("should return 400 when publicId query parameter is omitted", async () => {
      const res = await request(app)
        .delete("/api/upload/image")
        .set("Authorization", `Bearer ${tokenA}`);

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toContain("publicId");
    });

    it("should return 403 when trying to delete an image owned by another tenant", async () => {
      const victimPublicId = `bodyforge/users/${userIdB}/progress/photo`;

      (cloudinaryService.deleteImage as jest.Mock).mockRejectedValue(
        new AppError("Access denied: You do not have permission to delete this asset.", 403)
      );

      const res = await request(app)
        .delete(`/api/upload/image?publicId=${encodeURIComponent(victimPublicId)}`)
        .set("Authorization", `Bearer ${tokenA}`);

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toContain("Access denied");
    });

    it("should return 400 when publicId query contains path traversal segments", async () => {
      const traversalId = `bodyforge/users/${userIdA}/../${userIdB}/progress/photo`;

      (cloudinaryService.deleteImage as jest.Mock).mockRejectedValue(
        new AppError("Path traversal segments ('.' or '..') are strictly prohibited.", 400)
      );

      const res = await request(app)
        .delete(`/api/upload/image?publicId=${encodeURIComponent(traversalId)}`)
        .set("Authorization", `Bearer ${tokenA}`);

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toContain("Path traversal");
    });

    it("should successfully delete an image owned by the authenticated user", async () => {
      const ownedPublicId = `bodyforge/users/${userIdA}/progress/photo`;

      (cloudinaryService.deleteImage as jest.Mock).mockResolvedValue(true);

      const res = await request(app)
        .delete(`/api/upload/image?publicId=${encodeURIComponent(ownedPublicId)}`)
        .set("Authorization", `Bearer ${tokenA}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.deleted).toBe(true);
      expect(cloudinaryService.deleteImage).toHaveBeenCalledWith(
        ownedPublicId,
        userIdA
      );
    });

    it("should return 404 on obsolete wildcard path parameter route", async () => {
      const res = await request(app)
        .delete(`/api/upload/image/bodyforge/users/${userIdA}/progress/photo`)
        .set("Authorization", `Bearer ${tokenA}`);

      // The obsolete wildcard route was removed; Express returns 404
      expect(res.status).toBe(404);
    });
  });
});
