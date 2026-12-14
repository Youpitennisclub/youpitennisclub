import { describe, expect, it } from "vitest";
import {
  berlinDateTime,
  buildSlotsForDate,
  calendarDay,
  isOfficialBookingSlot,
  isValidCalendarRange,
  ymd,
} from "../../src/lib/calendar-schedule";

describe("Berlin calendar instants", () => {
  it("accepts a fourteen-day autumn DST range without accepting longer ranges", () => {
    expect(isValidCalendarRange("2026-10-18T22:00:00Z", "2026-11-01T23:00:00Z")).toBe(true);
    expect(isValidCalendarRange("2026-10-18T22:00:00Z", "2026-11-02T23:00:00Z")).toBe(false);
    expect(isValidCalendarRange("2027-03-21T23:00:00Z", "2027-04-04T22:00:00Z")).toBe(true);
  });
  it.each([
    ["2026-10-07", 14, "2026-10-07T12:00:00.000Z"], // CEST, UTC+2
    ["2026-10-26", 13, "2026-10-26T12:00:00.000Z"], // CET, UTC+1
    ["2027-03-28", 11, "2027-03-28T09:00:00.000Z"], // CEST, UTC+2
    ["2027-03-29", 19, "2027-03-29T17:00:00.000Z"], // CEST, UTC+2
  ])("converts %s %s:00 Berlin time across CET/CEST", (date, hour, expected) => {
    expect(berlinDateTime(date, hour).toISOString()).toBe(expected);
  });

  it("uses the Berlin calendar date even around device midnight", () => {
    expect(ymd(new Date("2026-12-13T23:30:00.000Z"))).toBe("2026-12-14");
    expect(ymd(new Date("2026-12-14T00:30:00.000Z"))).toBe("2026-12-14");
  });

  it("generates the same Sunday hours from Berlin day markers", () => {
    expect(buildSlotsForDate(calendarDay("2026-12-13")).map((slot) => slot.start.toISOString())).toEqual([
      "2026-12-13T10:00:00.000Z",
      "2026-12-13T11:00:00.000Z",
    ]);
  });
});

describe("official booking-slot validation", () => {
  it("accepts the existing Sunday 13 December 12:00 BFC slot", () => {
    expect(isOfficialBookingSlot({
      starts_at: "2026-12-13T11:00:00.000Z",
      venue: "alemannia",
      duration: 60,
      camp: false,
    })).toBe(true);
  });

  it.each([
    ["2026-12-13T09:00:00.000Z", "alemannia", 60], // nonexistent 10:00 slot
    ["2026-12-13T11:00:00.000Z", "longline", 60], // wrong club
    ["2026-12-13T11:00:00.000Z", "alemannia", 90], // wrong duration
    ["2026-12-24T10:00:00.000Z", "alemannia", 60], // rest day
  ])("rejects a nonexistent or invalid slot: %s %s %s", (starts_at, venue, duration) => {
    expect(isOfficialBookingSlot({ starts_at, venue: venue as "alemannia" | "longline", duration, camp: false })).toBe(false);
  });
});
