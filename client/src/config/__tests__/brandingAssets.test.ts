import fs from "node:fs";
import path from "node:path";

const clientDir = path.resolve(__dirname, "../../..");

function readPngDimensions(filePath: string): {
  width: number;
  height: number;
  colorType: number;
} {
  const buf = fs.readFileSync(filePath);
  expect(buf.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
    colorType: buf[25],
  };
}

describe("Official BodyForge AI Brand Assets & Manifest Configuration", () => {
  it("preserves the approved master brand PNG without distortion", () => {
    const masterPath = path.join(
      clientDir,
      "assets",
      "branding",
      "bodyforge-app-icon-master.png"
    );
    expect(fs.existsSync(masterPath)).toBe(true);
    const { width, height } = readPngDimensions(masterPath);
    expect(width).toBe(height);
    expect(width).toBeGreaterThanOrEqual(1024);
  });

  it("references only BodyForge brand icons in index.html and removes legacy SVG favicon", () => {
    const html = fs.readFileSync(path.join(clientDir, "index.html"), "utf8");
    expect(html).toContain('href="/favicon.ico"');
    expect(html).toContain('href="/favicon.png"');
    expect(html).toContain('href="/apple-touch-icon.png"');
    expect(html).not.toContain("favicon.svg");
    expect(html).not.toContain("apple-touch-icon-180x180.png");
  });

  it("configures VitePWA manifest and assets with BodyForge standard and maskable icons", () => {
    const viteConfig = fs.readFileSync(
      path.join(clientDir, "vite.config.ts"),
      "utf8"
    );
    expect(viteConfig).toContain("favicon.ico");
    expect(viteConfig).toContain("favicon.png");
    expect(viteConfig).toContain("apple-touch-icon.png");
    expect(viteConfig).toContain("/pwa-192x192.png");
    expect(viteConfig).toContain("/pwa-512x512.png");
    expect(viteConfig).toContain("/pwa-192x192-maskable.png");
    expect(viteConfig).toContain("/pwa-512x512-maskable.png");
    expect(viteConfig).not.toContain("favicon.svg");
    expect(viteConfig).not.toContain("apple-touch-icon-180x180.png");
    expect(viteConfig).not.toContain("maskable-icon-512x512.png");
  });

  it("provides valid multi-size favicon and all required Web/PWA PNG outputs", () => {
    const icoPath = path.join(clientDir, "public", "favicon.ico");
    const ico = fs.readFileSync(icoPath);
    expect(ico.readUInt16LE(0)).toBe(0);
    expect(ico.readUInt16LE(2)).toBe(1);
    const entryCount = ico.readUInt16LE(4);
    expect(entryCount).toBeGreaterThanOrEqual(2);
    const icoWidths: number[] = [];
    for (let i = 0; i < entryCount; i += 1) {
      icoWidths.push(ico[6 + i * 16] || 256);
    }
    expect(icoWidths).toEqual(expect.arrayContaining([16, 32, 48]));

    const expectedPngs: Array<[string, number]> = [
      ["favicon.png", 32],
      ["apple-touch-icon.png", 180],
      ["pwa-192x192.png", 192],
      ["pwa-512x512.png", 512],
      ["pwa-192x192-maskable.png", 192],
      ["pwa-512x512-maskable.png", 512],
    ];
    for (const [filename, expectedDim] of expectedPngs) {
      const dims = readPngDimensions(path.join(clientDir, "public", filename));
      expect(dims.width).toBe(expectedDim);
      expect(dims.height).toBe(expectedDim);
      // Opaque RGB PNG
      expect(dims.colorType).toBe(2);
    }
  });

  it("configures Android launcher, round, and adaptive icons across all densities", () => {
    const resDir = path.join(clientDir, "android", "app", "src", "main", "res");
    const manifest = fs.readFileSync(
      path.join(clientDir, "android", "app", "src", "main", "AndroidManifest.xml"),
      "utf8"
    );
    expect(manifest).toContain('android:icon="@mipmap/ic_launcher"');
    expect(manifest).toContain('android:roundIcon="@mipmap/ic_launcher_round"');

    const adaptiveXml = fs.readFileSync(
      path.join(resDir, "mipmap-anydpi-v26", "ic_launcher.xml"),
      "utf8"
    );
    expect(adaptiveXml).toContain("@mipmap/ic_launcher_background");
    expect(adaptiveXml).toContain("@mipmap/ic_launcher_foreground");

    const densities: Array<[string, number, number]> = [
      ["mdpi", 48, 108],
      ["hdpi", 72, 162],
      ["xhdpi", 96, 216],
      ["xxhdpi", 144, 324],
      ["xxxhdpi", 192, 432],
    ];
    for (const [density, launcherSize, adaptiveSize] of densities) {
      const dir = path.join(resDir, `mipmap-${density}`);
      expect(readPngDimensions(path.join(dir, "ic_launcher.png")).width).toBe(launcherSize);
      expect(readPngDimensions(path.join(dir, "ic_launcher_round.png")).width).toBe(launcherSize);
      expect(readPngDimensions(path.join(dir, "ic_launcher_foreground.png")).width).toBe(adaptiveSize);
      expect(readPngDimensions(path.join(dir, "ic_launcher_background.png")).width).toBe(adaptiveSize);
    }
  });

  it("configures an opaque 1024x1024 iOS AppIcon asset catalogue entry", () => {
    const appIconDir = path.join(
      clientDir,
      "ios",
      "App",
      "App",
      "Assets.xcassets",
      "AppIcon.appiconset"
    );
    const contents = JSON.parse(
      fs.readFileSync(path.join(appIconDir, "Contents.json"), "utf8")
    ) as {
      images: Array<{ filename: string; size: string; idiom: string; platform: string }>;
    };
    expect(contents.images).toHaveLength(1);
    expect(contents.images[0]).toEqual({
      filename: "AppIcon-512@2x.png",
      idiom: "universal",
      platform: "ios",
      size: "1024x1024",
    });

    const dims = readPngDimensions(path.join(appIconDir, "AppIcon-512@2x.png"));
    expect(dims.width).toBe(1024);
    expect(dims.height).toBe(1024);
    // Opaque RGB (no alpha channel per Apple App Store requirements)
    expect(dims.colorType).toBe(2);
  });
});
