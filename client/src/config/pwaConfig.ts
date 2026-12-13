export const BODYFORGE_PWA_WORKBOX_CONFIG = {
  globPatterns: ["**/*.{js,css,html,svg,png,ico}"],
  cleanupOutdatedCaches: true,
  navigateFallbackDenylist: [/^\/api\//],
  runtimeCaching: [
    {
      // Never cache authenticated or private API traffic in Service Worker storage
      urlPattern: ({ url }: { url: URL }) => url.pathname.startsWith("/api/"),
      handler: "NetworkOnly" as const,
    },
  ],
};
