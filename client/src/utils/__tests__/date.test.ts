import {
  getLocalDateString,
  shiftDateString,
  formatShortDateLabel,
  formatFriendlyDateLabel,
} from "../date";

describe("Frontend Date Utilities (Timezone & Calendar Safety)", () => {
  it("formats local calendar dates without UTC day shifting", () => {
    const lateLocalEvening = new Date(2026, 11, 13, 23, 55, 0);
    const earlyLocalMorning = new Date(2026, 0, 1, 0, 5, 0);

    expect(getLocalDateString(lateLocalEvening)).toBe("2026-12-13");
    expect(getLocalDateString(earlyLocalMorning)).toBe("2026-01-01");
  });

  it("shifts YYYY-MM-DD strings across month, leap-year, and year boundaries", () => {
    expect(shiftDateString("2026-03-01", -1)).toBe("2026-02-28");
    expect(shiftDateString("2024-03-01", -1)).toBe("2024-02-29");
    expect(shiftDateString("2026-12-31", 1)).toBe("2027-01-01");
    expect(shiftDateString("2026-01-01", -1)).toBe("2025-12-31");
  });

  it("handles malformed, null, or undefined date inputs gracefully without throwing", () => {
    expect(formatShortDateLabel(null)).toBe("—");
    expect(formatShortDateLabel(undefined)).toBe("—");
    expect(formatShortDateLabel("not-a-date")).toBe("—");
    expect(formatShortDateLabel("2026-02-30")).toBe("—");

    expect(formatFriendlyDateLabel(null)).toBe("—");
    expect(formatFriendlyDateLabel("bad-value")).toBe("—");

    const today = getLocalDateString();
    expect(formatFriendlyDateLabel(today)).toBe("Today");
    expect(formatFriendlyDateLabel(shiftDateString(today, -1))).toBe("Yesterday");
  });
});
