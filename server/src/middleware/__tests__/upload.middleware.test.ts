import sharp from "sharp";
import {
  detectImageSignature,
  handleImageSanitization,
  processAndSanitizeImage,
} from "../upload.middleware";

describe("Upload Middleware & Security Sanitization (M4.2.2.2 Hardened)", () => {
  let validJpegBuffer: Buffer;
  let validPngBuffer: Buffer;
  let validWebpBuffer: Buffer;
  let largeDimensionsBuffer: Buffer;

  beforeAll(async () => {
    // Generate real valid test images using Sharp
    validJpegBuffer = await sharp({
      create: {
        width: 100,
        height: 100,
        channels: 3,
        background: { r: 255, g: 0, b: 0 },
      },
    })
      .jpeg()
      .toBuffer();

    validPngBuffer = await sharp({
      create: {
        width: 100,
        height: 100,
        channels: 4,
        background: { r: 0, g: 255, b: 0, alpha: 1 },
      },
    })
      .png()
      .toBuffer();

    validWebpBuffer = await sharp({
      create: {
        width: 100,
        height: 100,
        channels: 3,
        background: { r: 0, g: 0, b: 255 },
      },
    })
      .webp()
      .toBuffer();

    // 2400x1600 image (~3.84 MP) to verify resizing bounds
    largeDimensionsBuffer = await sharp({
      create: {
        width: 2400,
        height: 1600,
        channels: 3,
        background: { r: 128, g: 128, b: 128 },
      },
    })
      .jpeg()
      .toBuffer();
  });

  describe("Magic Byte Detection (detectImageSignature)", () => {
    it("should correctly identify a valid JPEG binary signature", () => {
      const result = detectImageSignature(validJpegBuffer);
      expect(result).toBe("jpeg");
    });

    it("should correctly identify a valid PNG binary signature", () => {
      const result = detectImageSignature(validPngBuffer);
      expect(result).toBe("png");
    });

    it("should correctly identify a valid WebP binary signature", () => {
      const result = detectImageSignature(validWebpBuffer);
      expect(result).toBe("webp");
    });

    it("should reject text file content disguised as an image", () => {
      const spoofedTextBuffer = Buffer.from("Hello world, this is plain text masquerading as an image!");
      const result = detectImageSignature(spoofedTextBuffer);
      expect(result).toBeNull();
    });

    it("should reject SVG XML content", () => {
      const svgBuffer = Buffer.from("<svg xmlns=\"http://www.w3.org/2000/svg\"><circle r=\"10\"/></svg>");
      const result = detectImageSignature(svgBuffer);
      expect(result).toBeNull();
    });

    it("should reject PDF document content", () => {
      const pdfBuffer = Buffer.from("%PDF-1.4 \n1 0 obj\n<<>>\nendobj");
      const result = detectImageSignature(pdfBuffer);
      expect(result).toBeNull();
    });

    it("should reject an empty buffer or buffer with insufficient bytes", () => {
      expect(detectImageSignature(Buffer.from([]))).toBeNull();
      expect(detectImageSignature(Buffer.from([0xFF, 0xD8]))).toBeNull();
    });
  });

  describe("Decompression Bomb & Pixel Limit Protection", () => {
    it("should reject images that exceed configured maxInputPixels", async () => {
      // largeDimensionsBuffer is 2400 x 1600 = 3,840,000 pixels.
      // Setting maxInputPixels to 1,000,000 should trigger a 400 rejection.
      await expect(
        processAndSanitizeImage(largeDimensionsBuffer, { maxInputPixels: 1_000_000 })
      ).rejects.toMatchObject({
        statusCode: 400,
        message: expect.stringContaining("Image dimensions exceed the maximum allowed limit"),
      });
    });

    it("should process images within the configured pixel limit safely", async () => {
      // validJpegBuffer is 100 x 100 = 10,000 pixels.
      const processed = await processAndSanitizeImage(validJpegBuffer, { maxInputPixels: 50_000 });
      expect(processed).toBeDefined();
      expect(processed.width).toBe(100);
      expect(processed.height).toBe(100);
    });
  });

  describe("Image Sanitization, Dimension Bounding & EXIF Stripping", () => {
    it("should sanitize valid JPEG and return processed metadata", async () => {
      const processed = await processAndSanitizeImage(validJpegBuffer);
      expect(processed).toBeDefined();
      expect(processed.mimeType).toBe("image/jpeg");
      expect(processed.format).toBe("jpeg");
      expect(processed.width).toBe(100);
      expect(processed.height).toBe(100);
      expect(processed.size).toBeGreaterThan(0);
      expect(Buffer.isBuffer(processed.buffer)).toBe(true);

      // Verify all EXIF/GPS metadata is completely stripped
      const outputMetadata = await sharp(processed.buffer).metadata();
      expect(outputMetadata.exif).toBeUndefined();
      expect(outputMetadata.icc).toBeUndefined();
    });

    it("should sanitize valid PNG and return processed metadata", async () => {
      const processed = await processAndSanitizeImage(validPngBuffer);
      expect(processed).toBeDefined();
      expect(processed.mimeType).toBe("image/png");
      expect(processed.format).toBe("png");
      expect(processed.width).toBe(100);
      expect(processed.height).toBe(100);
    });

    it("should sanitize valid WebP and return processed metadata", async () => {
      const processed = await processAndSanitizeImage(validWebpBuffer);
      expect(processed).toBeDefined();
      expect(processed.mimeType).toBe("image/webp");
      expect(processed.format).toBe("webp");
      expect(processed.width).toBe(100);
      expect(processed.height).toBe(100);
    });

    it("should downscale dimensions exceeding 1920px while preserving aspect ratio", async () => {
      const processed = await processAndSanitizeImage(largeDimensionsBuffer);
      expect(processed.width).toBe(1920);
      // Original 2400x1600 -> aspect ratio 1.5 -> 1920x1280
      expect(processed.height).toBe(1280);
    });

    it("should throw a 400 when processing a corrupted image buffer", async () => {
      // Valid header prefix (>= 12 bytes) followed by corrupted bytes
      const corruptBuffer = Buffer.concat([
        Buffer.from([0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, 0x4A, 0x46, 0x49, 0x46, 0x00, 0x01]),
        Buffer.alloc(20, 0xAA),
      ]);
      await expect(processAndSanitizeImage(corruptBuffer)).rejects.toMatchObject({
        statusCode: 400,
        message: expect.stringContaining("file is corrupted or malformed"),
      });
    });

    it("clears raw req.file.buffer on sanitization failure and premature client abort (L2)", async () => {
      const corruptReq: any = {
        file: {
          buffer: Buffer.from("not-an-image"),
          size: 12,
          mimetype: "image/jpeg",
        },
      };
      const nextErr = jest.fn();
      await handleImageSanitization(corruptReq, {} as any, nextErr);

      expect(nextErr).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
      expect(corruptReq.file.buffer).toBeUndefined();
      expect(corruptReq.processedImage).toBeUndefined();

      const abortedReq: any = {
        isAborted: true,
        file: {
          buffer: Buffer.from(validJpegBuffer),
          size: validJpegBuffer.length,
          mimetype: "image/jpeg",
        },
      };
      const nextAbort = jest.fn();
      await handleImageSanitization(abortedReq, {} as any, nextAbort);

      expect(nextAbort).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 499 }));
      expect(abortedReq.file.buffer).toBeUndefined();
      expect(abortedReq.processedImage).toBeUndefined();
    });
  });
});
