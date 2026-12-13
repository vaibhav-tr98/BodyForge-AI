import fs from "node:fs";
import path from "node:path";
import { BODYFORGE_PWA_WORKBOX_CONFIG } from "../pwaConfig";

describe("PWA Workbox Service Worker API Isolation", () => {
  it("excludes all /api/ endpoints from SPA navigation fallback while keeping frontend routes eligible", () => {
    const denylist = BODYFORGE_PWA_WORKBOX_CONFIG.navigateFallbackDenylist;
    expect(denylist.length).toBeGreaterThan(0);

    const apiPaths = [
      "/api/auth/login",
      "/api/workouts",
      "/api/programs",
      "/api/analytics/summary",
      "/api/users/me/profile",
    ];
    for (const apiPath of apiPaths) {
      expect(denylist.some((pattern) => pattern.test(apiPath))).toBe(true);
    }

    const spaRoutes = ["/", "/login", "/dashboard", "/programs", "/workouts/history"];
    for (const route of spaRoutes) {
      expect(denylist.some((pattern) => pattern.test(route))).toBe(false);
    }
  });

  it("forces NetworkOnly for all /api/ runtimeCaching matches and clears outdated caches", () => {
    expect(BODYFORGE_PWA_WORKBOX_CONFIG.cleanupOutdatedCaches).toBe(true);
    expect(BODYFORGE_PWA_WORKBOX_CONFIG.runtimeCaching).toHaveLength(1);

    const apiRule = BODYFORGE_PWA_WORKBOX_CONFIG.runtimeCaching[0];
    expect(apiRule.handler).toBe("NetworkOnly");

    expect(apiRule.urlPattern({ url: new URL("https://app.bodyforge.example.com/api/workouts") })).toBe(true);
    expect(apiRule.urlPattern({ url: new URL("https://app.bodyforge.example.com/api/auth/me") })).toBe(true);
    expect(apiRule.urlPattern({ url: new URL("https://app.bodyforge.example.com/dashboard") })).toBe(false);
    expect(apiRule.urlPattern({ url: new URL("https://app.bodyforge.example.com/assets/index.js") })).toBe(false);
  });

  it("wires BODYFORGE_PWA_WORKBOX_CONFIG directly into vite.config.ts without overrides", () => {
    const viteConfigPath = path.resolve(__dirname, "../../../vite.config.ts");
    const viteConfigSource = fs.readFileSync(viteConfigPath, "utf8");

    expect(viteConfigSource).toMatch(
      /import\s+\{\s*BODYFORGE_PWA_WORKBOX_CONFIG\s*\}\s+from\s+["']\.\/src\/config\/pwaConfig(\.js)?["']/
    );
    expect(viteConfigSource).toContain("workbox: BODYFORGE_PWA_WORKBOX_CONFIG");
  });
});
