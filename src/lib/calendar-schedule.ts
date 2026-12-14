import { isRemovedLonglineDate, isRemovedMondayHour } from "./calendar-availability";
import { OUTDOOR_UNTIL } from "./prices";

export const BERLIN_TIME_ZONE = "Europe/Berlin";

export type Level = "total_beginner" | "beginner" | "intermediate" | "advanced";
/** "open" = mixed slot, no level defined */
export type SlotLevel = Level | "open";
export type Venue = "alemannia" | "longline";

export type Slot = {
  start: Date;
  duration: number;
  level: SlotLevel;
  venue: Venue;
  camp?: boolean;
  indoor?: boolean;
};

const berlinFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: BERLIN_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

type BerlinParts = { year: number; month: number; day: number; hour: number; minute: number; second: number };

function berlinParts(date: Date): BerlinParts {
  const values: Record<string, number> = {};
  for (const part of berlinFormatter.formatToParts(date)) {
    if (part.type !== "literal") values[part.type] = Number(part.value);
  }
  return {
    year: values["year"]!,
    month: values["month"]!,
    day: values["day"]!,
    hour: values["hour"]!,
    minute: values["minute"]!,
    second: values["second"]!,
  };
}

/** Berlin calendar date for an instant, independent of the visitor's device timezone. */
export function ymd(date: Date): string {
  const p = berlinParts(date);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

/** A timezone-neutral calendar-day marker used only for navigating the Berlin calendar. */
export function calendarDay(date: string): Date {
  return new Date(`${date}T12:00:00.000Z`);
}

/** Convert a Berlin wall-clock time to its real instant, including CET/CEST transitions. */
export function berlinDateTime(date: string, hour: number, minute = 0): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match || !Number.isInteger(hour) || hour < 0 || hour > 23 || !Number.isInteger(minute) || minute < 0 || minute > 59) {
    throw new Error("Invalid Berlin date or time");
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const wallClock = Date.UTC(year, month - 1, day, hour, minute, 0);
  let instant = wallClock;

  // The offset can differ on either side of a DST transition, so resolve it iteratively.
  for (let i = 0; i < 3; i += 1) {
    const p = berlinParts(new Date(instant));
    const representedAsUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    const offset = representedAsUtc - instant;
    instant = wallClock - offset;
  }

  const check = berlinParts(new Date(instant));
  if (check.year !== year || check.month !== month || check.day !== day || check.hour !== hour || check.minute !== minute) {
    throw new Error("This Berlin wall-clock time does not exist");
  }
  return new Date(instant);
}

export function berlinHourOf(date: Date): number {
  return berlinParts(date).hour;
}

function weekday(date: string): number {
  return calendarDay(date).getUTCDay();
}

export function startOfDay(date: Date): Date {
  return calendarDay(ymd(date));
}

/** Fourteen Berlin calendar days may span 335, 336, or 337 real hours at DST. */
export function isValidCalendarRange(from: string, to: string): boolean {
  const start = new Date(from);
  const end = new Date(to);
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || start >= end) return false;
  return calendarDay(ymd(end)).getTime() - calendarDay(ymd(start)).getTime() <= 14 * 86400000 &&
    end.getTime() - start.getTime() <= 14 * 86400000 + 3600000;
}

/** Monday of the Berlin week containing date. */
export function startOfWeekMonday(date: Date): Date {
  const result = startOfDay(date);
  result.setUTCDate(result.getUTCDate() - ((result.getUTCDay() + 6) % 7));
  return result;
}

export function fmtDay(date: Date, locale = "en-GB"): string {
  return date.toLocaleDateString(locale, { weekday: "long", day: "2-digit", month: "long", timeZone: BERLIN_TIME_ZONE });
}

export function fmtLongDay(date: Date): string {
  return fmtDay(date);
}

export function fmtTime(date: Date): string {
  return date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: BERLIN_TIME_ZONE });
}

export function endTime(slot: Slot): string {
  return fmtTime(new Date(slot.start.getTime() + slot.duration * 60000));
}

/** Available court hours (1h slots), per weekday and per club. */
const CLUB_HOURS: Record<number, { club: Venue; hours: number[] }[]> = {
  1: [{ club: "alemannia", hours: [13, 14, 15] }],
  2: [{ club: "alemannia", hours: [12, 13, 14] }],
  3: [{ club: "alemannia", hours: [14, 15, 16] }],
  4: [{ club: "alemannia", hours: [12, 13, 14] }],
  5: [{ club: "longline", hours: [12, 13, 14, 15, 16] }],
};

const LONGLINE_SATURDAYS: Record<string, number[]> = {
  "2026-11-21": [14, 15],
  "2026-11-28": [16],
  "2026-12-05": [15],
  "2026-12-12": [14, 15],
  "2026-12-19": [14, 15],
  "2027-01-02": [14, 15, 16],
  "2027-01-09": [15, 16],
  "2027-01-16": [14, 15],
  "2027-01-23": [14, 15],
};

const MONDAY_EVENING_HOURS = [19, 20, 21];
const MONDAY_EVENING_UNTIL = "2027-03-31";
const CAMP_DAYS = ["2026-08-17", "2026-08-18", "2026-08-20"];
const SPECIAL_90MIN_DAYS: Record<string, number> = {
  "2026-10-07": 17,
  "2026-10-09": 17,
  "2026-10-12": 17,
};
const EXTRA_60MIN_DAYS: Record<string, number[]> = {
  "2026-10-09": [16],
  "2026-10-10": [16, 17],
  "2026-12-06": [11, 12],
};
const HOLIDAY_BFC_HOURS: Record<string, number[]> = {
  "2026-12-25": [15, 16, 17, 18, 19],
  "2026-12-26": [13, 14, 15],
  "2026-12-28": [17, 18, 19],
  "2026-12-29": [17, 18, 19],
  "2026-12-30": [17, 18, 19],
  "2027-01-02": [13, 14],
};
const INDOOR_60MIN_DAYS: Record<string, number[]> = {
  "2026-10-07": [21],
  "2026-10-20": [18, 19, 20, 21],
  "2026-10-21": [18, 19, 20, 21],
};
const EVENING_ONLY_DAYS: Record<string, number[]> = {
  "2026-10-08": [20, 21],
};
const OUTDOOR_DAYS = new Set(["2026-10-07", "2026-10-09"]);
const OUTDOOR_WEEKDAY_HOURS = [12, 13, 14, 15, 16, 17];
const LONGLINE_FROM = "2026-10-12";
const REST_DAYS = ["2026-12-05", "2026-12-24", "2026-12-31"];
const REMOVED_HOURS: Record<string, number[]> = {
  "2026-12-25": [20, 21],
  "2026-12-11": [20, 21],
  "2026-11-19": [13, 14, 20],
};

export const FIRST_OPEN_DAY = "2026-10-07";
export const SEASON_END = calendarDay("2027-04-04");

function isOutdoorWeekday(date: string): boolean {
  const day = weekday(date);
  return day >= 1 && day <= 5 && date <= OUTDOOR_UNTIL;
}

function isOutdoorSaturday(date: string): boolean {
  return weekday(date) === 6 && date <= OUTDOOR_UNTIL;
}

export function isOutdoorDay(date: Date): boolean {
  const dateString = ymd(date);
  if (EVENING_ONLY_DAYS[dateString]) return false;
  return OUTDOOR_DAYS.has(dateString) || isOutdoorWeekday(dateString) || isOutdoorSaturday(dateString);
}

export function buildSlotsForDate(date: Date): Slot[] {
  const dateString = ymd(date);
  const day = weekday(dateString);
  if (dateString < FIRST_OPEN_DAY || dateString > "2027-04-04") return [];

  const slots: Slot[] = [];
  const isCampDay = CAMP_DAYS.includes(dateString);
  const addSlot = (hour: number, venue: Venue, duration = 60, options: Pick<Slot, "camp" | "indoor"> = {}) => {
    slots.push({ start: berlinDateTime(dateString, hour), duration, level: "open", venue, ...options });
  };
  const hasHour = (hour: number, venue?: Venue) => slots.some((slot) => berlinHourOf(slot.start) === hour && (!venue || slot.venue === venue));

  const eveningOnly = EVENING_ONLY_DAYS[dateString];
  if (eveningOnly) {
    for (const hour of eveningOnly) addSlot(hour, "alemannia");
    return slots.sort((a, b) => a.start.getTime() - b.start.getTime());
  }

  const outdoorWeekday = isOutdoorWeekday(dateString);
  const dayEntries = [...(CLUB_HOURS[day] ?? [])];
  if (outdoorWeekday && !dayEntries.some((entry) => entry.club === "alemannia")) {
    dayEntries.push({ club: "alemannia", hours: OUTDOOR_WEEKDAY_HOURS });
  }
  for (const { club, hours } of dayEntries) {
    if (club === "longline" && dateString < LONGLINE_FROM) continue;
    const effectiveHours = outdoorWeekday && club === "alemannia"
      ? [...new Set([...hours, ...OUTDOOR_WEEKDAY_HOURS])].sort((a, b) => a - b)
      : hours;
    for (const hour of effectiveHours) {
      if (dateString === "2026-10-12" && hour < 15) continue;
      if (club === "longline" && day === 5 && dateString >= "2026-12-02" && (hour === 12 || hour === 13)) continue;
      if (isCampDay && hour >= 18) continue;
      addSlot(hour, club);
    }
  }

  for (const hour of EXTRA_60MIN_DAYS[dateString] ?? []) {
    if (!hasHour(hour)) addSlot(hour, "alemannia");
  }
  for (const hour of INDOOR_60MIN_DAYS[dateString] ?? []) addSlot(hour, "alemannia", 60, { indoor: true });

  const specialHour = SPECIAL_90MIN_DAYS[dateString];
  if (specialHour !== undefined && !hasHour(specialHour)) addSlot(specialHour, "alemannia", 90);
  if (isCampDay) slots.push({ start: berlinDateTime(dateString, 18, 30), duration: 120, level: "open", venue: "alemannia", camp: true });

  if (day === 0 && dateString >= "2026-12-13" && dateString <= "2027-04-04") {
    for (const hour of [11, 12]) if (!hasHour(hour, "alemannia")) addSlot(hour, "alemannia", 60, { indoor: true });
  }

  const nextWeek = dateString >= "2026-10-26" && dateString <= "2026-10-30";
  let extraHours: number[] = [];
  if (nextWeek) extraHours = [18, 19, 20];
  else if (dateString >= "2026-11-02") {
    if (day === 1) extraHours = [20, 21];
    if (day === 3) extraHours = [21];
    if (day === 4 || day === 5) extraHours = [20, 21];
  }
  for (const hour of extraHours) if (!hasHour(hour, "alemannia")) addSlot(hour, "alemannia", 60, { indoor: true });

  const saturdayHours = LONGLINE_SATURDAYS[dateString] ?? (day === 6 && dateString >= "2026-11-14" && dateString !== "2027-01-30" ? [14, 15] : []);
  for (const hour of saturdayHours) addSlot(hour, "longline", 60, { indoor: true });

  if (day === 1 && dateString >= "2026-11-16" && dateString <= MONDAY_EVENING_UNTIL) {
    for (const hour of MONDAY_EVENING_HOURS) if (!hasHour(hour, "alemannia")) addSlot(hour, "alemannia", 60, { indoor: true });
  }
  for (const hour of HOLIDAY_BFC_HOURS[dateString] ?? []) {
    if (!hasHour(hour, "alemannia")) addSlot(hour, "alemannia", 60, { indoor: true });
  }

  if (REST_DAYS.includes(dateString)) return [];
  const removed = REMOVED_HOURS[dateString];
  return slots
    .filter((slot) => {
      const hour = berlinHourOf(slot.start);
      return !removed?.includes(hour) &&
        !isRemovedMondayHour(dateString, hour) &&
        !(slot.venue === "longline" && isRemovedLonglineDate(dateString));
    })
    .sort((a, b) => a.start.getTime() - b.start.getTime());
}

/** Exact allow-list check used by the server before any booking is saved. */
export function isOfficialBookingSlot(input: {
  starts_at: string;
  venue: Venue;
  duration: number;
  camp?: boolean;
}): boolean {
  const start = new Date(input.starts_at);
  if (!Number.isFinite(start.getTime())) return false;
  return buildSlotsForDate(start).some((slot) =>
    slot.start.getTime() === start.getTime() &&
    slot.venue === input.venue &&
    slot.duration === input.duration &&
    Boolean(slot.camp) === Boolean(input.camp)
  );
}
