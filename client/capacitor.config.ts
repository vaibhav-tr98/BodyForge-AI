import type { CapacitorConfig } from "@capacitor/cli";

// Initial application identifier; confirm domain ownership and store configuration before public store submission.
const config: CapacitorConfig = {
  appId: "com.bodyforge.ai",
  appName: "BodyForge AI",
  webDir: "dist",
  backgroundColor: "#F7F8FA",
  server: {
    androidScheme: "https",
    iosScheme: "capacitor",
  },
  plugins: {
    LocalNotifications: {
      smallIcon: "ic_stat_rest_timer",
      iconColor: "#0891B2",
    },
  },
};

export default config;
