import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";
import { BODYFORGE_PWA_WORKBOX_CONFIG } from "./src/config/pwaConfig.js";

export default defineConfig(({ mode }) => {
  const isNativeBuild = mode === "native";

  return {
    plugins: [
      react(),
      tailwindcss(),
      ...(!isNativeBuild
        ? [
            VitePWA({
              registerType: "autoUpdate",
              includeAssets: ["favicon.ico", "favicon.png", "apple-touch-icon.png"],
              manifest: {
                name: "BodyForge AI",
                short_name: "BodyForge",
                description: "AI-powered progressive workout tracker",
                theme_color: "#0f172a",
                background_color: "#000000",
                display: "standalone",
                start_url: "/",
                orientation: "portrait",
                icons: [
                  {
                    src: "/pwa-192x192.png",
                    sizes: "192x192",
                    type: "image/png",
                    purpose: "any",
                  },
                  {
                    src: "/pwa-512x512.png",
                    sizes: "512x512",
                    type: "image/png",
                    purpose: "any",
                  },
                  {
                    src: "/pwa-192x192-maskable.png",
                    sizes: "192x192",
                    type: "image/png",
                    purpose: "maskable",
                  },
                  {
                    src: "/pwa-512x512-maskable.png",
                    sizes: "512x512",
                    type: "image/png",
                    purpose: "maskable",
                  },
                ],
              },
              workbox: BODYFORGE_PWA_WORKBOX_CONFIG,
            }),
          ]
        : []),
    ],
  };
});
