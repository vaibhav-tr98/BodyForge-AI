import { Writable } from "stream";
import { v2 as cloudinary } from "cloudinary";
import {
  cloudinaryService,
  validateTenantPublicId,
} from "../cloudinary.service";
import { env } from "../../config/env";

// Mock Cloudinary SDK
jest.mock("cloudinary", () => ({
  v2: {
    config: jest.fn(),
    url: jest.fn(
      (publicId: string, options?: any) =>
        `https://res.cloudinary.com/test-cloud/image/authenticated/s--signature--/${publicId}`
    ),
    uploader: {
      upload_stream: jest.fn(),
      destroy: jest.fn(),
    },
  },
}));

describe("Cloudinary Service & Multi-Tenant Isolation (M4.2.2.2 Hardened)", () => {
  const userIdA = "user_111111111111111111111111";
  const userIdB = "user_222222222222222222222222";

  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe("validateTenantPublicId", () => {
    it("should accept valid canonical public IDs belonging to the authenticated user", () => {
      const validId = `bodyforge/users/${userIdA}/progress/img_test-123`;
      const result = validateTenantPublicId(validId, userIdA);
      expect(result.isValid).toBe(true);
      expect(result.normalizedId).toBe(validId);
    });

    it("should reject path traversal attempts (..)", () => {
      const traversalId = `bodyforge/users/${userIdA}/../${userIdB}/progress/victim`;
      const result = validateTenantPublicId(traversalId, userIdA);
      expect(result.isValid).toBe(false);
      expect(result.statusCode).toBe(400);
      expect(result.error).toContain("Path traversal");
    });

    it("should reject nested traversal attempts (../../)", () => {
      const traversalId = `bodyforge/users/${userIdA}/../../other/secret`;
      const result = validateTenantPublicId(traversalId, userIdA);
      expect(result.isValid).toBe(false);
      expect(result.statusCode).toBe(400);
    });

    it("should reject repeated slashes (//)", () => {
      const repeatedSlashId = `bodyforge/users//${userIdA}/progress/photo`;
      const result = validateTenantPublicId(repeatedSlashId, userIdA);
      expect(result.isValid).toBe(false);
      expect(result.statusCode).toBe(400);
      expect(result.error).toContain("repeated path separators");
    });

    it("should reject backslashes (\\)", () => {
      const backslashId = `bodyforge\\users\\${userIdA}\\progress\\photo`;
      const result = validateTenantPublicId(backslashId, userIdA);
      expect(result.isValid).toBe(false);
      expect(result.statusCode).toBe(400);
      expect(result.error).toContain("invalid, backslash, or encoded characters");
    });

    it("should reject URL-encoded separators (%2F or %2e%2e)", () => {
      const encodedId = `bodyforge%2Fusers%2F${userIdA}%2Fprogress%2Fphoto`;
      const result = validateTenantPublicId(encodedId, userIdA);
      expect(result.isValid).toBe(false);
      expect(result.statusCode).toBe(400);
    });

    it("should reject neighboring user IDs (exact segment match)", () => {
      const user1 = "user_1";
      const user10 = "user_10";
      const user10Id = `bodyforge/users/${user10}/progress/photo`;

      const result = validateTenantPublicId(user10Id, user1);
      expect(result.isValid).toBe(false);
      expect(result.statusCode).toBe(403);
      expect(result.error).toContain("Access denied");
    });

    it("should reject unauthorized folders outside allowlist", () => {
      const unauthFolderId = `bodyforge/users/${userIdA}/unauthorized_folder/photo`;
      const result = validateTenantPublicId(unauthFolderId, userIdA);
      expect(result.isValid).toBe(false);
      expect(result.statusCode).toBe(400);
      expect(result.error).toContain("not an authorized storage folder");
    });

    it("should reject empty, non-string, or null IDs", () => {
      expect(validateTenantPublicId("", userIdA).isValid).toBe(false);
      expect(validateTenantPublicId("   ", userIdA).isValid).toBe(false);
      expect(validateTenantPublicId(null, userIdA).isValid).toBe(false);
      expect(validateTenantPublicId(undefined, userIdA).isValid).toBe(false);
    });
  });

  describe("uploadImage", () => {
    it("should default progress folder to authenticated access and generate signed delivery URL", async () => {
      const mockResult = {
        public_id: `bodyforge/users/${userIdA}/progress/img_123`,
        url: "http://res.cloudinary.com/test-cloud/image/upload/sample.jpg",
        secure_url: "https://res.cloudinary.com/test-cloud/image/upload/sample.jpg",
        width: 800,
        height: 600,
        format: "jpeg",
        bytes: 123456,
      };

      (cloudinary.uploader.upload_stream as jest.Mock).mockImplementation(
        (options, callback) => {
          const stream = new Writable({
            write(_chunk, _encoding, next) {
              next();
            },
            final(next) {
              callback(null, mockResult);
              next();
            },
          });
          return stream;
        }
      );

      const buffer = Buffer.from("fake-image-bytes");
      const result = await cloudinaryService.uploadImage(buffer, {
        userId: userIdA,
        folder: "progress",
      });

      expect(result.publicId).toBe(mockResult.public_id);
      expect(result.accessType).toBe("authenticated");
      expect(result.secureUrl).toContain("s--signature--");

      expect(cloudinary.uploader.upload_stream).toHaveBeenCalledWith(
        expect.objectContaining({
          folder: `bodyforge/users/${userIdA}/progress`,
          type: "authenticated",
          resource_type: "image",
        }),
        expect.any(Function)
      );

      expect(cloudinary.url).toHaveBeenCalledWith(
        mockResult.public_id,
        expect.objectContaining({
          type: "authenticated",
          sign_url: true,
          secure: true,
        })
      );
    });

    it("enforces authenticated access for progress folder even if accessType='upload' is passed internally", async () => {
      const mockResult = {
        public_id: `bodyforge/users/${userIdA}/progress/img_priv`,
        url: "http://res.cloudinary.com/test-cloud/image/upload/sample.jpg",
        secure_url: "https://res.cloudinary.com/test-cloud/image/upload/sample.jpg",
        width: 800,
        height: 600,
        format: "jpeg",
        bytes: 123456,
      };

      (cloudinary.uploader.upload_stream as jest.Mock).mockImplementation(
        (_options, callback) => {
          const stream = new Writable({
            write(_chunk, _encoding, next) {
              next();
            },
            final(next) {
              callback(null, mockResult);
              next();
            },
          });
          return stream;
        }
      );

      const buffer = Buffer.from("fake-image-bytes");
      const result = await cloudinaryService.uploadImage(buffer, {
        userId: userIdA,
        folder: "progress",
        accessType: "upload",
      });

      expect(result.accessType).toBe("authenticated");
      expect(cloudinary.uploader.upload_stream).toHaveBeenCalledWith(
        expect.objectContaining({
          type: "authenticated",
        }),
        expect.any(Function)
      );
    });

    it("should support explicit public upload access when requested", async () => {
      const mockResult = {
        public_id: `bodyforge/users/${userIdA}/meals/public_meal`,
        url: "http://res.cloudinary.com/test-cloud/image/upload/sample.jpg",
        secure_url: "https://res.cloudinary.com/test-cloud/image/upload/sample.jpg",
        width: 800,
        height: 600,
        format: "jpeg",
        bytes: 54321,
      };

      (cloudinary.uploader.upload_stream as jest.Mock).mockImplementation(
        (options, callback) => {
          const stream = new Writable({
            write(_chunk, _encoding, next) {
              next();
            },
            final(next) {
              callback(null, mockResult);
              next();
            },
          });
          return stream;
        }
      );

      const buffer = Buffer.from("fake-meal-bytes");
      const result = await cloudinaryService.uploadImage(buffer, {
        userId: userIdA,
        folder: "meals",
        accessType: "upload",
      });

      expect(result.accessType).toBe("upload");
      expect(result.secureUrl).toBe(mockResult.secure_url);
      expect(cloudinary.uploader.upload_stream).toHaveBeenCalledWith(
        expect.objectContaining({
          type: "upload",
        }),
        expect.any(Function)
      );
    });
  });

  describe("deleteImage & Strict Ownership Enforcement", () => {
    it("should allow a user to delete their own image", async () => {
      const ownedPublicId = `bodyforge/users/${userIdA}/progress/photo_123`;

      (cloudinary.uploader.destroy as jest.Mock).mockResolvedValue({
        result: "ok",
      });

      const result = await cloudinaryService.deleteImage(ownedPublicId, userIdA);

      expect(result).toBe(true);
      expect(cloudinary.uploader.destroy).toHaveBeenCalledWith(
        ownedPublicId,
        expect.objectContaining({
          resource_type: "image",
          invalidate: true,
        })
      );
    });

    it("should NEVER invoke Cloudinary destroy on path traversal attempt", async () => {
      const traversalId = `bodyforge/users/${userIdA}/../${userIdB}/progress/victim_photo`;

      await expect(
        cloudinaryService.deleteImage(traversalId, userIdA)
      ).rejects.toMatchObject({
        statusCode: 400,
        message: expect.stringContaining("Path traversal"),
      });

      expect(cloudinary.uploader.destroy).not.toHaveBeenCalled();
    });

    it("should NEVER invoke Cloudinary destroy when deleting another user's asset", async () => {
      const victimPublicId = `bodyforge/users/${userIdB}/progress/victim_photo`;

      await expect(
        cloudinaryService.deleteImage(victimPublicId, userIdA)
      ).rejects.toMatchObject({
        statusCode: 403,
        message: expect.stringContaining("Access denied"),
      });

      expect(cloudinary.uploader.destroy).not.toHaveBeenCalled();
    });
  });

  describe("generateDeliveryUrl", () => {
    it("should generate signed delivery URL for asset owner", () => {
      const ownedPublicId = `bodyforge/users/${userIdA}/progress/photo_123`;
      const url = cloudinaryService.generateDeliveryUrl(ownedPublicId, userIdA);

      expect(url).toContain("s--signature--");
      expect(cloudinary.url).toHaveBeenCalledWith(
        ownedPublicId,
        expect.objectContaining({
          type: "authenticated",
          sign_url: true,
          secure: true,
        })
      );
    });

    it("should throw 403 when requesting signed delivery URL for another user's asset", () => {
      const otherUserAsset = `bodyforge/users/${userIdB}/progress/photo_123`;
      expect(() =>
        cloudinaryService.generateDeliveryUrl(otherUserAsset, userIdA)
      ).toThrow();
    });

    it("should throw 503 on generateDeliveryUrl when Cloudinary is unconfigured", () => {
      const savedSecret = env.cloudinaryApiSecret;
      env.cloudinaryApiSecret = "";
      try {
        const ownedPublicId = `bodyforge/users/${userIdA}/progress/photo_123`;
        expect(() =>
          cloudinaryService.generateDeliveryUrl(ownedPublicId, userIdA)
        ).toThrow(/Image storage service is not configured/);
      } finally {
        env.cloudinaryApiSecret = savedSecret;
      }
    });
  });
});
