import { uploadImage, deleteImage, compressAndStripClientImage } from "../upload.service";
import { api } from "../api";

jest.mock("../api", () => ({
  api: {
    post: jest.fn(),
    delete: jest.fn(),
  },
  getErrorMessage: jest.fn((err: unknown) => {
    if (err instanceof Error) return err.message;
    if (typeof err === "object" && err !== null && "message" in err) {
      const msg = (err as { message?: unknown }).message;
      if (typeof msg === "string" && msg) return msg;
    }
    return "An unexpected error occurred";
  }),
}));

describe("Upload Service (client/src/services/upload.service.ts - M4.2.2.2 Hardened)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe("uploadImage", () => {
    it("should construct multipart FormData with AbortSignal and post to /api/upload/image", async () => {
      const mockResult = {
        url: "http://res.cloudinary.com/demo/image/upload/sample.jpg",
        secureUrl: "https://res.cloudinary.com/demo/image/upload/sample.jpg",
        publicId: "bodyforge/users/123/progress/img",
        width: 800,
        height: 600,
        format: "jpeg",
        bytes: 12345,
        accessType: "authenticated",
      };

      (api.post as jest.Mock).mockResolvedValue({
        data: {
          success: true,
          data: mockResult,
        },
      });

      const fakeFile = new Blob(["fake-image-content"], { type: "image/jpeg" });
      const progressCallback = jest.fn();
      const controller = new AbortController();

      const result = await uploadImage(fakeFile, {
        folder: "progress",
        accessType: "authenticated",
        signal: controller.signal,
        onProgress: progressCallback,
      });

      expect(result).toEqual(mockResult);
      expect(api.post).toHaveBeenCalledWith(
        "/api/upload/image",
        expect.any(FormData),
        expect.objectContaining({
          signal: controller.signal,
          timeout: 45000,
          onUploadProgress: expect.any(Function),
        })
      );
      const callOptionsCheck = (api.post as jest.Mock).mock.calls[0][2];
      expect(callOptionsCheck.headers).toBeUndefined();

      // Verify onUploadProgress calculation
      const callOptions = (api.post as jest.Mock).mock.calls[0][2];
      callOptions.onUploadProgress({ loaded: 50, total: 100 });
      expect(progressCallback).toHaveBeenCalledWith(50);
    });

    it("should throw an error when API response success is false", async () => {
      (api.post as jest.Mock).mockResolvedValue({
        data: {
          success: false,
          message: "Upload quota exceeded",
        },
      });

      const fakeFile = new Blob(["fake-image-content"], { type: "image/jpeg" });
      await expect(uploadImage(fakeFile)).rejects.toThrow("Upload quota exceeded");
    });
  });

  describe("deleteImage", () => {
    it("should URL-encode public ID and send standardized query parameter DELETE request", async () => {
      (api.delete as jest.Mock).mockResolvedValue({
        data: {
          success: true,
          data: { deleted: true },
        },
      });

      const publicId = "bodyforge/users/123/progress/photo_1";
      await deleteImage(publicId);

      expect(api.delete).toHaveBeenCalledWith(
        `/api/upload/image?publicId=${encodeURIComponent(publicId)}`
      );
    });

    it("should throw when delete API response success is false", async () => {
      (api.delete as jest.Mock).mockResolvedValue({
        data: {
          success: false,
          message: "Image not found",
        },
      });

      await expect(deleteImage("invalid_id")).rejects.toThrow("Image not found");
    });
  });

  describe("compressAndStripClientImage", () => {
    it("should fallback gracefully to original file when Canvas is unavailable in environment", async () => {
      const fakeFile = new File(["dummy"], "test.jpg", { type: "image/jpeg" });
      const result = await compressAndStripClientImage(fakeFile);
      expect(result).toBe(fakeFile);
    });
  });
});
