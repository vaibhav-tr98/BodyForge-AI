import sharp from "sharp";
import {
  validateSanitizedImage,
  detectImageSignature,
  hashImageBuffer,
  bufferToInlineData,
  MAX_VISION_FILE_SIZE_BYTES,
  MAX_VISION_DIMENSION,
} from "../imagePayload.util";
import { VisionInputError } from "../../../services/vision/vision.errors";

describe("Vision Image Payload Utilities (imagePayload.util)", () => {
  let validJpegBuffer: Buffer;
  let validPngBuffer: Buffer;
  let validWebpBuffer: Buffer;
  let validImage: {
    buffer: Buffer;
    mimeType: "image/jpeg";
    width: number;
    height: number;
    sizeBytes: number;
  };

  beforeAll(async () => {
    validJpegBuffer = await sharp({
      create: {
        width: 80,
        height: 60,
        channels: 3,
        background: { r: 220, g: 40, b: 40 },
      },
    })
      .jpeg()
      .toBuffer();

    validPngBuffer = await sharp({
      create: {
        width: 80,
        height: 60,
        channels: 4,
        background: { r: 40, g: 220, b: 40, alpha: 1 },
      },
    })
      .png()
      .toBuffer();

    validWebpBuffer = await sharp({
      create: {
        width: 80,
        height: 60,
        channels: 3,
        background: { r: 40, g: 40, b: 220 },
      },
    })
      .webp()
      .toBuffer();

    validImage = {
      buffer: validJpegBuffer,
      mimeType: "image/jpeg",
      width: 800,
      height: 600,
      sizeBytes: validJpegBuffer.length,
    };
  });

  describe("detectImageSignature", () => {
    it("detects valid JPEG, PNG, and WebP binary signatures", () => {
      expect(detectImageSignature(validJpegBuffer)).toBe("jpeg");
      expect(detectImageSignature(validPngBuffer)).toBe("png");
      expect(detectImageSignature(validWebpBuffer)).toBe("webp");
    });

    it("returns null for empty, truncated, or non-image buffers", () => {
      expect(detectImageSignature(Buffer.alloc(0))).toBeNull();
      expect(detectImageSignature(Buffer.from([0xff, 0xd8, 0xff]))).toBeNull();
      expect(detectImageSignature(Buffer.from("plain-text-content-12345"))).toBeNull();
    });
  });

  describe("validateSanitizedImage", () => {
    it("accepts valid sanitized JPEG, PNG, and WebP buffers with matching MIME types", () => {
      const jpegResult = validateSanitizedImage(validImage);
      expect(jpegResult.buffer).toBe(validJpegBuffer);
      expect(jpegResult.mimeType).toBe("image/jpeg");
      expect(jpegResult.width).toBe(800);
      expect(jpegResult.height).toBe(600);
      expect(jpegResult.sizeBytes).toBe(validJpegBuffer.length);

      const pngResult = validateSanitizedImage({
        buffer: validPngBuffer,
        mimeType: "image/png",
        width: 640,
        height: 480,
        sizeBytes: validPngBuffer.length,
      });
      expect(pngResult.mimeType).toBe("image/png");
      expect(pngResult.sizeBytes).toBe(validPngBuffer.length);

      const webpResult = validateSanitizedImage({
        buffer: validWebpBuffer,
        mimeType: "image/webp",
        width: 320,
        height: 240,
        sizeBytes: validWebpBuffer.length,
      });
      expect(webpResult.mimeType).toBe("image/webp");
      expect(webpResult.sizeBytes).toBe(validWebpBuffer.length);
    });

    it("accepts ProcessedImage contract where size and matching format are used", () => {
      const processedImage = {
        buffer: validPngBuffer,
        format: "png" as const,
        mimeType: "image/png",
        width: 1024,
        height: 768,
        size: validPngBuffer.length,
      };
      const result = validateSanitizedImage(processedImage);
      expect(result.mimeType).toBe("image/png");
      expect(result.sizeBytes).toBe(validPngBuffer.length);
      expect(result.width).toBe(1024);
      expect(result.height).toBe(768);
    });

    it("rejects spoofed MIME types where buffer contains non-image data (text, SVG, PDF, GIF)", () => {
      const spoofedPayloads = [
        Buffer.from("fake-jpeg-image-bytes-data"),
        Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><circle r="10"/></svg>'),
        Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj"),
        Buffer.from("GIF89a\x01\x00\x01\x00\x80\x00\x00\xff\xff\xff"),
      ];

      for (const payload of spoofedPayloads) {
        for (const mimeType of ["image/jpeg", "image/png", "image/webp"] as const) {
          expect(() =>
            validateSanitizedImage({
              ...validImage,
              buffer: payload,
              mimeType,
              sizeBytes: payload.length,
            })
          ).toThrow(VisionInputError);
        }
      }
    });

    it("rejects invalid, truncated, or malformed binary signatures", () => {
      const truncated = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
      const invalidJpegMarker = Buffer.from([
        0xff, 0xd8, 0xff, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
      ]);
      const randomBytes = Buffer.alloc(32, 0x42);

      for (const badBuffer of [truncated, invalidJpegMarker, randomBytes]) {
        expect(() =>
          validateSanitizedImage({
            ...validImage,
            buffer: badBuffer,
            sizeBytes: badBuffer.length,
          })
        ).toThrow(VisionInputError);
      }
    });

    it("rejects mismatched MIME type and actual binary signature", () => {
      expect(() =>
        validateSanitizedImage({
          ...validImage,
          buffer: validJpegBuffer,
          mimeType: "image/png",
        })
      ).toThrow(VisionInputError);

      expect(() =>
        validateSanitizedImage({
          ...validImage,
          buffer: validPngBuffer,
          mimeType: "image/jpeg",
        })
      ).toThrow(VisionInputError);

      expect(() =>
        validateSanitizedImage({
          ...validImage,
          buffer: validWebpBuffer,
          mimeType: "image/jpeg",
        })
      ).toThrow(VisionInputError);

      expect(() =>
        validateSanitizedImage({
          buffer: validJpegBuffer,
          format: "png",
          mimeType: "image/jpeg",
          width: 100,
          height: 100,
          size: validJpegBuffer.length,
        })
      ).toThrow(VisionInputError);
    });

    it("rejects non-object or null input", () => {
      expect(() => validateSanitizedImage(null)).toThrow(VisionInputError);
      expect(() => validateSanitizedImage("not-an-object")).toThrow(VisionInputError);
      expect(() => validateSanitizedImage(undefined)).toThrow(VisionInputError);
    });

    it("rejects missing or non-buffer buffer property", () => {
      expect(() =>
        validateSanitizedImage({ ...validImage, buffer: null as any })
      ).toThrow(VisionInputError);
      expect(() =>
        validateSanitizedImage({ ...validImage, buffer: "base64-string" as any })
      ).toThrow(VisionInputError);
    });

    it("rejects empty buffer (0 bytes)", () => {
      expect(() =>
        validateSanitizedImage({ ...validImage, buffer: Buffer.alloc(0) })
      ).toThrow(VisionInputError);
    });

    it("rejects buffers exceeding MAX_VISION_FILE_SIZE_BYTES (10MB)", () => {
      const oversizedBuffer = Buffer.alloc(MAX_VISION_FILE_SIZE_BYTES + 1);
      expect(() =>
        validateSanitizedImage({ ...validImage, buffer: oversizedBuffer })
      ).toThrow(VisionInputError);
    });

    it("rejects unsupported MIME types", () => {
      const unsupported = [
        "image/gif",
        "image/bmp",
        "image/tiff",
        "image/svg+xml",
        "application/pdf",
        "text/plain",
      ];
      for (const mimeType of unsupported) {
        expect(() =>
          validateSanitizedImage({ ...validImage, mimeType: mimeType as any })
        ).toThrow(VisionInputError);
      }
    });

    it("rejects invalid dimensions (zero, negative, fractional rounding to zero, NaN, Infinity)", () => {
      expect(() =>
        validateSanitizedImage({ ...validImage, width: 0 })
      ).toThrow(VisionInputError);
      expect(() =>
        validateSanitizedImage({ ...validImage, height: -10 })
      ).toThrow(VisionInputError);
      expect(() =>
        validateSanitizedImage({ ...validImage, width: 0.2 })
      ).toThrow(VisionInputError);
      expect(() =>
        validateSanitizedImage({ ...validImage, width: NaN })
      ).toThrow(VisionInputError);
      expect(() =>
        validateSanitizedImage({ ...validImage, height: Infinity })
      ).toThrow(VisionInputError);
    });

    it("rejects dimensions exceeding MAX_VISION_DIMENSION (1920px)", () => {
      expect(() =>
        validateSanitizedImage({ ...validImage, width: MAX_VISION_DIMENSION + 1 })
      ).toThrow(VisionInputError);
      expect(() =>
        validateSanitizedImage({ ...validImage, height: 2500 })
      ).toThrow(VisionInputError);
    });

    it("rejects malformed sizeBytes metadata", () => {
      expect(() =>
        validateSanitizedImage({ ...validImage, sizeBytes: -5 })
      ).toThrow(VisionInputError);
      expect(() =>
        validateSanitizedImage({ ...validImage, sizeBytes: NaN })
      ).toThrow(VisionInputError);
      expect(() =>
        validateSanitizedImage({
          ...validImage,
          sizeBytes: MAX_VISION_FILE_SIZE_BYTES + 1,
        })
      ).toThrow(VisionInputError);
    });
  });

  describe("hashImageBuffer", () => {
    it("returns deterministic 64-character SHA-256 hex digest", () => {
      const hash1 = hashImageBuffer(validJpegBuffer);
      const hash2 = hashImageBuffer(validJpegBuffer);
      expect(hash1).toHaveLength(64);
      expect(hash1).toBe(hash2);
      expect(/^[a-f0-9]{64}$/.test(hash1)).toBe(true);
    });

    it("produces distinct hashes for different buffer contents", () => {
      const bufferA = Buffer.from("image-sample-A");
      const bufferB = Buffer.from("image-sample-B");
      expect(hashImageBuffer(bufferA)).not.toBe(hashImageBuffer(bufferB));
    });

    it("throws VisionInputError on invalid buffer input", () => {
      expect(() => hashImageBuffer(null as any)).toThrow(VisionInputError);
      expect(() => hashImageBuffer("string" as any)).toThrow(VisionInputError);
    });
  });

  describe("bufferToInlineData", () => {
    it("correctly converts image buffer to base64 inlineData payload", () => {
      const inlineData = bufferToInlineData(validImage);
      expect(inlineData.mimeType).toBe("image/jpeg");
      expect(inlineData.data).toBe(validJpegBuffer.toString("base64"));
    });
  });
});
