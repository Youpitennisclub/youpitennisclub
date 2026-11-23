import { describe, expect, it } from "vitest";
import { isRemovedMondayHour } from "../../src/lib/calendar-availability";

describe("Monday daytime removal", () => {
  it("removes 13, 14 and 15 on every Monday from November 23 through March 31", () => {
    for (let day = new Date("2026-11-23T12:00:00Z"); day <= new Date("2027-03-31T12:00:00Z"); day.setUTCDate(day.getUTCDate() + 7)) {
      for (const hour of [13, 14, 15]) expect(isRemovedMondayHour(day.toISOString().slice(0, 10), hour)).toBe(true);
    }
  });
  it("keeps other hours, weekdays and dates outside the range", () => {
    for (const hour of [12, 16, 19, 20, 21]) expect(isRemovedMondayHour("2026-11-23", hour)).toBe(false);
    expect(isRemovedMondayHour("2026-11-24", 13)).toBe(false);
    expect(isRemovedMondayHour("2026-11-16", 13)).toBe(false);
    expect(isRemovedMondayHour("2027-04-05", 13)).toBe(false);
  });
});