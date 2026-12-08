import { describe, expect, it } from "vitest";
import { buildSlotsForDate } from "../../src/routes/book";
import { ratesFor } from "../../src/lib/prices";

function hoursFor(date: string, venue: "alemannia" | "longline") {
  const [year, month, day] = date.split("-").map(Number);
  return buildSlotsForDate(new Date(year!, month! - 1, day!, 12))
    .filter((slot) => slot.venue === venue)
    .map((slot) => slot.start.getHours());
}

describe("December 2026 calendar changes", () => {
  it("makes 5 December a rest day and preserves the two existing rest days", () => {
    expect(hoursFor("2026-12-05", "alemannia")).toEqual([]);
    expect(hoursFor("2026-12-05", "longline")).toEqual([]);
    expect(hoursFor("2026-12-24", "alemannia")).toEqual([]);
    expect(hoursFor("2026-12-31", "alemannia")).toEqual([]);
  });

  it("adds Sunday 6 December BFC slots at 11:00 and 12:00 with weekday daytime prices", () => {
    expect(hoursFor("2026-12-06", "alemannia")).toEqual([11, 12]);
    for (const hour of [11, 12]) {
      expect(ratesFor("alemannia", hour, false, "2026-12-06").rates.map((rate) => rate.p)).toEqual(["€37", "€30", "€24"]);
    }
  });

  it("adds 11:00 and 12:00 at BFC on all 17 remaining Sundays without duplicating 6 December", () => {
    let sundays = 0;
    for (let day = new Date(2026, 11, 13, 12); day <= new Date(2027, 3, 4, 12); day.setDate(day.getDate() + 7)) {
      const date = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
      expect(hoursFor(date, "alemannia")).toEqual([11, 12]);
      sundays += 1;
    }
    expect(sundays).toBe(17);
    expect(sundays * 2).toBe(34);
    expect(hoursFor("2026-12-06", "alemannia")).toEqual([11, 12]);
  });

  it("adds only the 14:00 TC Longline slot on 19 December and keeps 15:00", () => {
    expect(hoursFor("2026-12-19", "longline")).toEqual([14, 15]);
  });

  it("adds the requested BFC holiday hours", () => {
    expect(hoursFor("2026-12-25", "alemannia")).toEqual(expect.arrayContaining([15, 16, 17, 18, 19]));
    expect(hoursFor("2026-12-26", "alemannia")).toEqual([13, 14, 15]);
    for (const date of ["2026-12-28", "2026-12-29", "2026-12-30"]) {
      expect(hoursFor(date, "alemannia")).toEqual(expect.arrayContaining([17, 18, 19]));
    }
    expect(hoursFor("2027-01-02", "alemannia")).toEqual([13, 14]);
  });

  it("removes Friday 12:00 and 13:00 at TC Longline from now on without changing earlier Fridays", () => {
    expect(hoursFor("2026-12-04", "longline")).toEqual([14, 15, 16]);
    expect(hoursFor("2027-03-26", "longline")).toEqual([14, 15, 16]);
    expect(hoursFor("2026-11-27", "longline")).toEqual([12, 13, 14, 15, 16]);
  });

  it.each([
    ["2026-12-25", [15, 16, 17, 18, 19]],
    ["2026-12-26", [13, 14, 15]],
    ["2027-01-01", [20, 21]],
  ])("removes every TC Longline slot on %s while preserving BFC Alemannia", (date, bfcHours) => {
    expect(hoursFor(date, "longline")).toEqual([]);
    expect(hoursFor(date, "alemannia")).toEqual(bfcHours);
  });
});
