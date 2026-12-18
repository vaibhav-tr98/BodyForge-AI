import {
  APP_NAV_DESTINATIONS,
  PRIMARY_NAV_DESTINATIONS,
  SECONDARY_NAV_DESTINATIONS,
  isImmersiveWorkoutSessionRoute,
  isMoreNavActive,
  resolveActiveNavId,
} from "../navigation";

describe("Navigation Configuration — Single Source of Truth", () => {
  it("defines 4 primary mobile tabs paired with More and 5 secondary destinations", () => {
    expect(PRIMARY_NAV_DESTINATIONS.map((d) => d.label)).toEqual([
      "Home",
      "Workouts",
      "Activities",
      "Coach",
    ]);
    expect(SECONDARY_NAV_DESTINATIONS.map((d) => d.label)).toEqual([
      "History",
      "Programs",
      "Nutrition",
      "Progress",
      "Profile",
    ]);
    expect(APP_NAV_DESTINATIONS).toHaveLength(9);
  });

  it("resolves primary, secondary, and nested route active states accurately", () => {
    expect(resolveActiveNavId("/dashboard")).toBe("home");
    expect(resolveActiveNavId("/workouts")).toBe("workouts");
    expect(resolveActiveNavId("/workouts/new")).toBe("workouts");
    expect(resolveActiveNavId("/workouts/abc123/edit")).toBe("workouts");
    expect(resolveActiveNavId("/workouts/session/sess1")).toBe("workouts");

    expect(resolveActiveNavId("/activities")).toBe("activities");
    expect(resolveActiveNavId("/coach")).toBe("coach");
    expect(resolveActiveNavId("/ai-coach")).toBe("coach");

    expect(resolveActiveNavId("/workouts/history")).toBe("history");
    expect(resolveActiveNavId("/workouts/session/sess1/detail")).toBe("history");
    expect(resolveActiveNavId("/programs")).toBe("programs");
    expect(resolveActiveNavId("/programs/builder")).toBe("programs");
    expect(resolveActiveNavId("/programs/prog1/analytics")).toBe("programs");
    expect(resolveActiveNavId("/nutrition")).toBe("nutrition");
    expect(resolveActiveNavId("/progress")).toBe("progress");
    expect(resolveActiveNavId("/profile")).toBe("profile");
  });

  it("flags More navigation as active for secondary and nested secondary routes", () => {
    expect(isMoreNavActive("/dashboard")).toBe(false);
    expect(isMoreNavActive("/workouts")).toBe(false);
    expect(isMoreNavActive("/workouts/new")).toBe(false);
    expect(isMoreNavActive("/activities")).toBe(false);
    expect(isMoreNavActive("/coach")).toBe(false);

    expect(isMoreNavActive("/workouts/history")).toBe(true);
    expect(isMoreNavActive("/workouts/session/sess1/detail")).toBe(true);
    expect(isMoreNavActive("/programs")).toBe(true);
    expect(isMoreNavActive("/programs/builder")).toBe(true);
    expect(isMoreNavActive("/programs/p1/analytics")).toBe(true);
    expect(isMoreNavActive("/nutrition")).toBe(true);
    expect(isMoreNavActive("/progress")).toBe(true);
    expect(isMoreNavActive("/profile")).toBe(true);
  });

  it("identifies live workout session routes while excluding detail view", () => {
    expect(isImmersiveWorkoutSessionRoute("/workouts/session/abc123")).toBe(true);
    expect(isImmersiveWorkoutSessionRoute("/workouts/session/abc123/detail")).toBe(false);
    expect(isImmersiveWorkoutSessionRoute("/workouts")).toBe(false);
  });
});
