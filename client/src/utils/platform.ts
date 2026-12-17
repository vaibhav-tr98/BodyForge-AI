import { Capacitor } from "@capacitor/core";

export type AppPlatform = "web" | "android" | "ios";

/**
 * Returns the runtime container platform using Capacitor's supported bridge API.
 * Future native-only integrations (sensors, health APIs) should branch through
 * this helper rather than duplicating platform checks across components.
 */
export function getAppPlatform(): AppPlatform {
  if (!Capacitor.isNativePlatform()) {
    return "web";
  }

  const platform = Capacitor.getPlatform();
  if (platform === "android" || platform === "ios") {
    return platform;
  }

  return "web";
}

export function isNativePlatform(): boolean {
  return Capacitor.isNativePlatform();
}

export function isAndroidNative(): boolean {
  return getAppPlatform() === "android";
}

export function isIOSNative(): boolean {
  return getAppPlatform() === "ios";
}

export function isWebPlatform(): boolean {
  return getAppPlatform() === "web";
}
