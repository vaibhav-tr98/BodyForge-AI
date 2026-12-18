import { Capacitor } from "@capacitor/core";
import {
  getAppPlatform,
  isAndroidNative,
  isIOSNative,
  isNativePlatform,
  isWebPlatform,
} from "../platform";

jest.mock("@capacitor/core", () => ({
  Capacitor: {
    isNativePlatform: jest.fn(),
    getPlatform: jest.fn(),
  },
}));

const mockedCapacitor = Capacitor as unknown as {
  isNativePlatform: jest.Mock;
  getPlatform: jest.Mock;
};

describe("platform runtime utility", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("identifies browser web environments accurately", () => {
    mockedCapacitor.isNativePlatform.mockReturnValue(false);
    mockedCapacitor.getPlatform.mockReturnValue("web");

    expect(getAppPlatform()).toBe("web");
    expect(isNativePlatform()).toBe(false);
    expect(isWebPlatform()).toBe(true);
    expect(isAndroidNative()).toBe(false);
    expect(isIOSNative()).toBe(false);
  });

  it("identifies native Android Capacitor environments accurately", () => {
    mockedCapacitor.isNativePlatform.mockReturnValue(true);
    mockedCapacitor.getPlatform.mockReturnValue("android");

    expect(getAppPlatform()).toBe("android");
    expect(isNativePlatform()).toBe(true);
    expect(isAndroidNative()).toBe(true);
    expect(isIOSNative()).toBe(false);
    expect(isWebPlatform()).toBe(false);
  });

  it("identifies native iOS Capacitor environments accurately", () => {
    mockedCapacitor.isNativePlatform.mockReturnValue(true);
    mockedCapacitor.getPlatform.mockReturnValue("ios");

    expect(getAppPlatform()).toBe("ios");
    expect(isNativePlatform()).toBe(true);
    expect(isIOSNative()).toBe(true);
    expect(isAndroidNative()).toBe(false);
    expect(isWebPlatform()).toBe(false);
  });

  it("falls back safely to web when native platform string is unrecognized", () => {
    mockedCapacitor.isNativePlatform.mockReturnValue(true);
    mockedCapacitor.getPlatform.mockReturnValue("electron");

    expect(getAppPlatform()).toBe("web");
    expect(isWebPlatform()).toBe(true);
  });
});
