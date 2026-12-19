import { nutritionEntrySchema, updateDayTrackingStatusSchema } from "./nutrition.validation";

describe("Nutrition Validation", () => {
  it("passes when quantity <= 10000", () => {
    const validData = {
      date: "2023-10-10",
      foodName: "Apple",
      quantity: 10000,
      unit: "g"
    };
    const result = nutritionEntrySchema.safeParse(validData);
    expect(result.success).toBe(true);
  });

  it("fails when quantity > 10000", () => {
    const invalidData = {
      date: "2023-10-10",
      foodName: "Apple",
      quantity: 10001,
      unit: "g"
    };
    const result = nutritionEntrySchema.safeParse(invalidData);
    expect(result.success).toBe(false);
  });

  it("validates day tracking status payloads", () => {
    for (const status of ["complete", "partial", "unknown"]) {
      const ok = updateDayTrackingStatusSchema.body.safeParse({
        date: "2026-12-19",
        trackingStatus: status,
      });
      expect(ok.success).toBe(true);
    }

    expect(
      updateDayTrackingStatusSchema.body.safeParse({
        date: "2026-12-19",
        trackingStatus: "finished",
      }).success
    ).toBe(false);
  });
});
