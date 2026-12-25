import fs from "node:fs";
import path from "node:path";
import capacitorConfig from "../../../capacitor.config";

describe("Capacitor & Vite Native Build Configuration", () => {
  it("configures BodyForge AI bundled offline assets without remote URLs or insecure flags", () => {
    expect(capacitorConfig.appId).toBe("com.bodyforge.ai");
    expect(capacitorConfig.appName).toBe("BodyForge AI");
    expect(capacitorConfig.webDir).toBe("dist");
    expect(capacitorConfig.server?.url).toBeUndefined();
    expect(capacitorConfig.server?.cleartext).toBeUndefined();
    expect(capacitorConfig.server?.allowNavigation).toBeUndefined();
    expect(capacitorConfig.server?.androidScheme).toBe("https");
    expect(capacitorConfig.server?.iosScheme).toBe("capacitor");
    expect(capacitorConfig.plugins?.LocalNotifications?.smallIcon).toBe("ic_stat_rest_timer");
    expect(capacitorConfig.plugins?.LocalNotifications?.iconColor).toBe("#0891B2");
  });

  it("disables VitePWA only in native mode while preserving PWA in standard builds", () => {
    const viteConfigPath = path.resolve(__dirname, "../../../vite.config.ts");
    const source = fs.readFileSync(viteConfigPath, "utf8");

    expect(source).toContain('mode === "native"');
    expect(source).toContain("!isNativeBuild");
    expect(source).toContain("VitePWA(");
    expect(source).toContain("workbox: BODYFORGE_PWA_WORKBOX_CONFIG");
  });

  it("configures build:native and Capacitor scripts alongside existing build script", () => {
    const pkgPath = path.resolve(__dirname, "../../../package.json");
    const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8")) as {
      scripts: Record<string, string>;
      dependencies: Record<string, string>;
      devDependencies: Record<string, string>;
    };

    expect(pkg.scripts.build).toBe("tsc -b && vite build");
    expect(pkg.scripts["build:native"]).toBe("tsc -b && vite build --mode native");
    expect(pkg.scripts["cap:sync"]).toBe("cap sync");
    expect(pkg.scripts["cap:open:android"]).toBe("cap open android");
    expect(pkg.scripts["cap:open:ios"]).toBe("cap open ios");

    expect(pkg.dependencies["@capacitor/core"]).toMatch(/^8\./);
    expect(pkg.dependencies["@capacitor/android"]).toMatch(/^8\./);
    expect(pkg.dependencies["@capacitor/ios"]).toMatch(/^8\./);
    expect(pkg.dependencies["@capacitor/app"]).toMatch(/^8\./);
    expect(pkg.dependencies["@capacitor/local-notifications"]).toMatch(/^8\./);
    expect(pkg.dependencies["@capacitor-community/keep-awake"]).toMatch(/^8\./);
    expect(pkg.devDependencies["@capacitor/cli"]).toMatch(/^8\./);
  });
});
