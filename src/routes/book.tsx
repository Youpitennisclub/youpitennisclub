import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { playerLabel } from "@/lib/player-label";
import { isRemovedLonglineDate, isRemovedMondayHour } from "@/lib/calendar-availability";
import { Button } from "@/components/ui/button";
import { PhotoPicker } from "@/components/PhotoPicker";
import { CopyNumberButton } from "@/components/CopyNumberButton";
import { handleWhatsAppClick, useWhatsAppLink, WhatsAppIcon } from "@/components/WhatsAppIcon";
import { EmailIcon, WithIcons } from "@/components/WordIcons";
import { TournamentModal, useTournamentSpots, TOURNAMENT_CAPACITY } from "@/components/TournamentModal";

import { BOOKING_NOTICE, CANCELLATION_POLICY, PARTNER_CANCELLATION_NOTE, MAX_PLAYERS, MIN_PLAYERS, canJoin, compatibleLevels } from "@/lib/booking-rules";
import { createBooking, listMyBookings, cancelMyBooking, getMyCredits } from "@/lib/bookings.functions";
import { adminPastBookings, isAdmin } from "@/lib/admin.functions";
import { AdminCredits } from "@/components/AdminCredits";
import { maxSessionPriceCents, sessionPriceCents } from "@/lib/prices";
import { OUTDOOR_UNTIL, PARTNER_DISCOUNT, isOutdoorSlot, ratesFor } from "@/lib/prices";
import wellhubLogoAsset from "@/assets/wellhub-logo.png.asset.json";
import urbanSportsClubLogoAsset from "@/assets/urban-sports-club-logo.png.asset.json";


export const Route = createFileRoute("/book")({
  head: () => ({
    meta: [
      { title: "Book your tennis session — Youpi Tennis Club Berlin" },
      {
        name: "description",
        content:
          "Reserve your tennis session in Berlin with Youpi Tennis Club. Pick a date, choose your level, and get an instant confirmation.",
      },
      { property: "og:title", content: "Book a tennis session in Berlin — Youpi Tennis Club" },
      {
        property: "og:description",
        content: "Book your tennis session in a few clicks. Beginner to advanced, EN/FR/DE.",
      },
      { property: "og:type", content: "website" },
      { property: "og:url", content: "https://youpitennisclub.com/book" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [{ rel: "canonical", href: "https://youpitennisclub.com/book" }],
  }),
  component: BookPage,
});

type Level = "total_beginner" | "beginner" | "intermediate" | "advanced";
/** "open" = mixed slot, no level defined */
type SlotLevel = Level | "open";
/** Clubs the sessions take place at. */
type Venue = "alemannia" | "longline";

const MAX_PER_SLOT = MAX_PLAYERS;

/* =========================================================================
   ADMIN CONFIG — edit the group names, the daily level rotation and the
   colors here. Everything in the calendar follows these settings.
   ========================================================================= */

/** Group names shown in the calendar (edit freely). "open" shows no label. */
const LEVEL_LABEL: Record<SlotLevel, string> = {
  total_beginner: "🌱 Total beginner",
  beginner: "🎾 Beginner",
  intermediate: "🔥 Intermediate",
  advanced: "🏆 Advanced",
  open: "",
};

/** Soft pastel group colors; club colors remain independent. */
const LEVEL_STYLE: Record<SlotLevel, string> = {
  total_beginner: "bg-level-total text-level-total-ink border-level-total",
  beginner: "bg-level-beginner text-level-beginner-ink border-level-beginner",
  intermediate: "bg-level-intermediate text-ink border-level-intermediate",
  advanced: "bg-level-advanced text-ink border-level-advanced",
  open: "bg-card text-ink border-border",
};

/** Club names — shown in the legend, on every slot, in the modals and in the emails. */
const VENUE_LABEL: Record<Venue, string> = {
  alemannia: "BFC Alemannia",
  longline: "TC Longline",
};

/** Club color codes: BFC Alemannia = navy blue, TC Longline = clay orange. */
const VENUE_STYLE: Record<Venue, string> = {
  alemannia: "bg-book-club-blue text-level-light border-book-club-blue",
  longline: "bg-book-club-teal text-level-light border-book-club-teal",
};

/* =========================================================================
   PACK 200 € — credits. The purchase follows the path the club already uses:
   a bank transfer to the coach's N26 account, an email to the coach who
   loads the credits, then the student books in the calendar.
   ========================================================================= */
const PACK_PRICE = 200;
const PACK_IBAN = "DE84 1001 1001 2694 8756 79";
const PACK_ACCOUNT_HOLDER = "Youcef Chaouch";
const PACK_REFERENCE = "First name + Last name package Winter 2026-27";
/** Split so the last token ("2026-27") is never orphaned on a line of its own. */
const PACK_REFERENCE_TAIL = PACK_REFERENCE.split(" ").slice(-1)[0];
const PACK_REFERENCE_HEAD = PACK_REFERENCE.slice(
  0,
  PACK_REFERENCE.length - PACK_REFERENCE_TAIL.length,
).trimEnd();

const MONTHS_EN = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** "2026-10-03" -> "3 October 2026" — the date as the student sees it on their transfer. */
function formatTransferDate(iso: string) {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!parts) return iso.trim();
  const year = Number(parts[1]);
  const month = Number(parts[2]);
  const day = Number(parts[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return iso.trim();
  return `${day} ${MONTHS_EN[month - 1]} ${year}`;
}

function packProofEmailLink({
  transferDate,
  firstName,
  lastName,
  amount,
}: {
  transferDate: string;
  firstName: string;
  lastName: string;
  amount: string;
}) {
  const studentName = `${firstName.trim()} ${lastName.trim()}`.trim() || "Student";
  const subject = `Pack €200 — transfer proof — ${studentName}`;
  const body = [
    "Hello Youpi,",
    "",
    "I have made the bank transfer for my Credit Pack.",
    "",
    `Transfer date: ${transferDate.trim() ? formatTransferDate(transferDate) : "To be completed"}`,
    `Student first name: ${firstName.trim() || "To be completed"}`,
    `Student last name: ${lastName.trim() || "To be completed"}`,
    `Amount: €${amount.trim() || PACK_PRICE}`,
    "",
    "I have attached the transfer proof to this email.",
    "",
    "Thank you!",
  ].join("\n");
  return `mailto:youpitennisclub@gmail.com?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

/** Available court hours (1h slots), per weekday and per club. */
const CLUB_HOURS: Record<number, { club: Venue; hours: number[] }[]> = {
  1: [{ club: "alemannia", hours: [13, 14, 15] }], // Mon — BFC Alemannia 13–16h
  2: [{ club: "alemannia", hours: [12, 13, 14] }], // Tue — BFC Alemannia 12–15h
  3: [{ club: "alemannia", hours: [14, 15, 16] }], // Wed — BFC Alemannia 14–17h
  4: [{ club: "alemannia", hours: [12, 13, 14] }], // Thu — BFC Alemannia 12–15h
  5: [{ club: "longline", hours: [12, 13, 14, 15, 16] }], // Fri — TC Longline 12–17h (11:00 removed for the season)
  // Sat — no BFC Alemannia slots any more; TC Longline Saturdays are listed in LONGLINE_SATURDAYS.
};

/** One-off TC Longline Saturday slots (evening rates apply). */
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
/** BFC Alemannia Monday evening slots 19:00–22:00, until the end of March 2027. */
const MONDAY_EVENING_HOURS = [19, 20, 21];
const MONDAY_EVENING_UNTIL = "2027-03-31";

/** Summer camp: 18:30–20:30 (2h), 2 coaches, groups of 4–6. */
const CAMP_DAYS = ["2026-08-17", "2026-08-18", "2026-08-20"];

/** One-off 90-min slots (17:00–18:30) at BFC Alemannia for the first winter week. */
const SPECIAL_90MIN_DAYS: Record<string, number> = {
  "2026-10-07": 17, // Wed 07.10
  "2026-10-09": 17, // Fri 09.10
  "2026-10-12": 17, // Mon 12.10
};
/** Extra one-off 1-hour slots at BFC Alemannia (outdoor days & one-off additions). */
const EXTRA_60MIN_DAYS: Record<string, number[]> = {
  "2026-10-09": [16], // Fri 09.10 — 16:00–17:00 outdoor
  "2026-10-10": [16, 17], // Sat 10.10 — 16:00–17:00 & 17:00–18:00
  "2026-12-06": [11, 12], // Sun 06.12 — 11:00–12:00 & 12:00–13:00
};
/** Additional holiday BFC slots; existing clubs and hours on those dates stay unchanged. */
const HOLIDAY_BFC_HOURS: Record<string, number[]> = {
  "2026-12-25": [15, 16, 17, 18, 19], // Fri 25.12 — 15:00–20:00
  "2026-12-26": [13, 14, 15], // Sat 26.12 — 13:00–16:00
  "2026-12-28": [17, 18, 19], // Mon 28.12 — 17:00–20:00
  "2026-12-29": [17, 18, 19], // Tue 29.12 — 17:00–20:00
  "2026-12-30": [17, 18, 19], // Wed 30.12 — 17:00–20:00
  "2027-01-02": [13, 14], // Sat 02.01 — 13:00–15:00
};
/** Indoor 1-hour slots at BFC Alemannia — labelled INDOOR in the calendar. */
const INDOOR_60MIN_DAYS: Record<string, number[]> = {
  "2026-10-07": [21], // Wed 07.10 — 21:00–22:00 indoor
  "2026-10-20": [18, 19, 20, 21],
  "2026-10-21": [18, 19, 20, 21],
};
/** Days where regular hours are replaced by special evening slots (BFC Alemannia). */
const EVENING_ONLY_DAYS: Record<string, number[]> = {
  "2026-10-08": [20, 21], // Thu 08.10 — 20:00–21:00 & 21:00–22:00 only
};
/** Days played outdoor — highlighted in the calendar. */
const OUTDOOR_DAYS = new Set(["2026-10-07", "2026-10-09"]);
/** Until OUTDOOR_UNTIL, every weekday offers outdoor slots 12:00–18:00 at BFC Alemannia. */
/** Outdoor hours on those weekdays (12:00–18:00 = slots starting 12–17). */
const OUTDOOR_WEEKDAY_HOURS = [12, 13, 14, 15, 16, 17];
function isOutdoorWeekday(date: Date) {
  const day = date.getDay();
  return day >= 1 && day <= 5 && ymd(date) <= OUTDOOR_UNTIL;
}
/** Until OUTDOOR_UNTIL, Saturdays are outdoor at BFC Alemannia 12:00–16:00 (replaces the indoor hours). */
function isOutdoorSaturday(date: Date) {
  return date.getDay() === 6 && ymd(date) <= OUTDOOR_UNTIL;
}
/** Outdoor slot = summer prices (no court fee). */
function slotOutdoor(slot: { venue: Venue; start: Date; indoor?: boolean }) {
  return (
    !slot.indoor &&
    isOutdoorSlot(slot.venue, ymd(slot.start), berlinHourOf(slot.start))
  );
}
function isOutdoorDay(date: Date) {
  // Evening-only days (e.g. Thu 08.10) are not outdoor days.
  if (EVENING_ONLY_DAYS[ymd(date)]) return false;
  return OUTDOOR_DAYS.has(ymd(date)) || isOutdoorWeekday(date) || isOutdoorSaturday(date);
}
/** TC Longline winter season starts on this date — no Longline slots before. */
const LONGLINE_FROM = "2026-10-12";

/* =========================================================================
   COACH SESSIONS — sessions the coach runs directly (booked outside the
   site). They are displayed in the calendar but cannot be booked here.
   ========================================================================= */
type CoachEvent = {
  title: string;
  /** "17:20–17:35" as shown on the card. */
  time: string;
  /** Names exactly as the coach lists them ("?" = player not confirmed). */
  players: string[];
  /** Colors the player pills like the calendar levels. */
  level?: SlotLevel;
  note?: string;
  /** Red highlight for special events (tournaments). */
  red?: boolean;
  /** Which modal a red event opens (default: tournament). */
  kind?: "dinner";
};

const COACH_EVENTS: Record<string, CoachEvent[]> = {
  "2026-10-07": [
    {
      title: "Schnuppertraining 5",
      time: "17:20–17:35",
      players: ["Ines", "Sumru"],
      note: "Sie spielen weiter kostenlos bis 18:15 Uhr, weil Tom draußen spielt und Abo. hat.",
    },
    { title: "Gruppe 1 Int.", time: "17:35–18:45", players: ["Kasia", "Kadiatou"], level: "intermediate" },
    { title: "Damenmannschaft", time: "19:00–20:20", players: ["Anna", "Lisa", "Vicky", "Natalia", "?", "?"] },
  ],
  "2026-10-10": [
    {
      title: "Gruppe 1 Fort.",
      time: "13:10–14:40",
      players: ["Anna K.", "Olesia"],
      level: "total_beginner",
      note: "20 Minuten Regen 🌦️",
    },
    { title: "Privatraining mit Kristin", time: "14:40–16:00", players: ["Kristin"], level: "advanced" },
  ],
  "2026-12-11": [{ title: "Christmas Dinner at BFC Alemannia", time: "18:00–21:00", players: [], red: true, kind: "dinner" }],
  "2027-01-30": [{ title: "Tournament", time: "15:00–18:00", players: [], red: true }],
};

/** Price grid shown in the booking modal: see ratesFor (club + hour). */

/* ========================================================================= */

type PublicBooking = {
  starts_at: string;
  level: Level;
  venue: Venue;
  first_name: string;
  last_initials: string;
  photo_url: string | null;
  confirmed?: boolean;
};

type Slot = {
  start: Date;
  duration: number;
  level: SlotLevel;
  venue: Venue;
  camp?: boolean;
  indoor?: boolean;
};

type MyBooking = {
  id: string;
  starts_at: string;
  level: Level;
  venue?: Venue;
  cancellable: boolean;
  cancelled?: boolean;
  payment_due?: boolean;
};

/** What the student sees right after booking: the session recap + how they pay. */
type Confirmation = {
  start: Date;
  duration: number;
  venue: Venue;
  level: Level;
  indoor?: boolean;
  camp?: boolean;
  confirmed: boolean;
  count: number;
  min: number;
  paidFromCredits: boolean;
  priceFromCents: number;
  priceToCents: number;
};

function ymd(d: Date) {
  const m = `${d.getMonth() + 1}`.padStart(2, "0");
  const day = `${d.getDate()}`.padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

/** No slots up to and including this date. */
const FIRST_OPEN_DAY = "2026-10-07";
/** Last day of the winter season — slots are listed up to and including this date. */
const SEASON_END = new Date("2027-04-04T23:59:59");

/** Minimum students of the same level to confirm a slot. */
function groupMin(_start: Date) {
  return MIN_PLAYERS;
}

export function buildSlotsForDate(date: Date): Slot[] {
  const day = date.getDay();
  if (ymd(date) < FIRST_OPEN_DAY) return [];

  const slots: Slot[] = [];
  const isCampDay = CAMP_DAYS.includes(ymd(date));

  // Special days: evening slots only, regular hours are not offered.
  const eveningOnly = EVENING_ONLY_DAYS[ymd(date)];
  if (eveningOnly) {
    for (const h of eveningOnly) {
      const d = new Date(date);
      d.setHours(h, 0, 0, 0);
      slots.push({ start: d, duration: 60, level: "open", venue: "alemannia" });
    }
    return slots.sort((a, b) => a.start.getTime() - b.start.getTime());
  }

  // 1-hour slots, only at the hours each club actually has free.
  // Until 24 Oct, every weekday is outdoor at BFC Alemannia 12:00–18:00.
  const outdoorWeekday = isOutdoorWeekday(date);
  const dayEntries = [...(CLUB_HOURS[day] ?? [])];
  // Fridays have no regular BFC hours — add the outdoor ones anyway.
  if (outdoorWeekday && !dayEntries.some((e) => e.club === "alemannia")) {
    dayEntries.push({ club: "alemannia", hours: OUTDOOR_WEEKDAY_HOURS });
  }
  for (const { club, hours } of dayEntries) {
    // TC Longline: winter season starts 12 Oct — no Longline slots before that.
    if (club === "longline" && ymd(date) < LONGLINE_FROM) continue;
    const effectiveHours =
      outdoorWeekday && club === "alemannia"
        ? [...new Set([...hours, ...OUTDOOR_WEEKDAY_HOURS])].sort((a, b) => a - b)
        : hours;
    for (const h of effectiveHours) {
      // Mon 12.10: slots only from 15:00.
      if (ymd(date) === "2026-10-12" && h < 15) continue;
      // From December 2026, TC Longline Fridays start at 14:00.
      if (club === "longline" && day === 5 && ymd(date) >= "2026-12-02" && (h === 12 || h === 13)) continue;
      if (isCampDay && h >= 18) continue;
      const d = new Date(date);
      d.setHours(h, 0, 0, 0);
      slots.push({ start: d, duration: 60, level: "open", venue: club });
    }
  }
  // Extra one-off 1-hour slots on the outdoor days (BFC Alemannia).
  for (const h of EXTRA_60MIN_DAYS[ymd(date)] ?? []) {
    if (slots.some((s) => s.start.getHours() === h)) continue;
    const d = new Date(date);
    d.setHours(h, 0, 0, 0);
    slots.push({ start: d, duration: 60, level: "open", venue: "alemannia" });
  }
  // Indoor 1-hour evening slots — highlighted as INDOOR.
  for (const h of INDOOR_60MIN_DAYS[ymd(date)] ?? []) {
    const d = new Date(date);
    d.setHours(h, 0, 0, 0);
    slots.push({ start: d, duration: 60, level: "open", venue: "alemannia", indoor: true });
  }
  // One-off 90-min slot 17:00–18:30 at BFC Alemannia.
  const specialHour = SPECIAL_90MIN_DAYS[ymd(date)];
  if (specialHour !== undefined && !slots.some((s) => s.start.getHours() === specialHour)) {
    const d = new Date(date);
    d.setHours(specialHour, 0, 0, 0);
    slots.push({ start: d, duration: 90, level: "open", venue: "alemannia" });
  }
  if (isCampDay) {
    const camp = new Date(date);
    camp.setHours(18, 30, 0, 0);
    slots.push({ start: camp, duration: 120, level: "open", venue: "alemannia", camp: true });
  }
  // Extra indoor slots at BFC Alemannia
  const dateStr = ymd(date);
  // New Sunday daytime BFC sessions, without duplicating the existing 6 December slots.
  if (day === 0 && dateStr >= "2026-12-13" && dateStr <= "2027-04-04") {
    for (const h of [11, 12]) {
      if (slots.some((s) => s.venue === "alemannia" && s.start.getHours() === h)) continue;
      const d = new Date(date);
      d.setHours(h, 0, 0, 0);
      slots.push({ start: d, duration: 60, level: "open", venue: "alemannia", indoor: true });
    }
  }
  const nextWeek = dateStr >= "2026-10-26" && dateStr <= "2026-10-30";
  let extraHours: number[] = [];

  if (nextWeek) {
    extraHours = [18, 19, 20]; // Mon–Fri, 18:00–21:00
  } else if (dateStr >= "2026-11-02") {
    if (day === 1) extraHours = [20, 21];      // Monday
    if (day === 3) extraHours = [21];          // Wednesday
    if (day === 4 || day === 5) extraHours = [20, 21]; // Thu–Fri
  }

  for (const h of extraHours) {
    if (slots.some(s => s.venue === "alemannia" && s.start.getHours() === h)) continue;
    const d = new Date(date);
    d.setHours(h, 0, 0, 0);
    slots.push({
      start: d,
      duration: 60,
      level: "open",
      venue: "alemannia",
      indoor: true,
    });
  }
  // TC Longline Saturdays.
  // Saturdays not listed: TC Longline 14:00–16:00.
  const satHours = LONGLINE_SATURDAYS[dateStr] ?? (day === 6 && dateStr >= "2026-11-14" && dateStr !== "2027-01-30" ? [14, 15] : []);
  for (const h of satHours) {
    const d = new Date(date);
    d.setHours(h, 0, 0, 0);
    slots.push({ start: d, duration: 60, level: "open", venue: "longline", indoor: true });
  }
  // BFC Alemannia Monday evenings 19:00–22:00 until end of March.
  if (day === 1 && dateStr >= "2026-11-16" && dateStr <= MONDAY_EVENING_UNTIL) {
    for (const h of MONDAY_EVENING_HOURS) {
      if (slots.some(s => s.venue === "alemannia" && s.start.getHours() === h)) continue;
      const d = new Date(date);
      d.setHours(h, 0, 0, 0);
      slots.push({ start: d, duration: 60, level: "open", venue: "alemannia", indoor: true });
    }
  }
  // Additional BFC holiday slots, kept separate so no existing club slot is displaced.
  for (const h of HOLIDAY_BFC_HOURS[dateStr] ?? []) {
    if (slots.some(s => s.venue === "alemannia" && s.start.getHours() === h)) continue;
    const d = new Date(date);
    d.setHours(h, 0, 0, 0);
    slots.push({ start: d, duration: 60, level: "open", venue: "alemannia", indoor: true });
  }
  if (REST_DAYS.includes(dateStr)) return [];
  const removed = REMOVED_HOURS[dateStr];
  const kept = slots.filter((s) =>
    !removed?.includes(s.start.getHours()) &&
    !isRemovedMondayHour(dateStr, s.start.getHours()) &&
    !(s.venue === "longline" && isRemovedLonglineDate(dateStr))
  );
  return kept.sort((a, b) => a.start.getTime() - b.start.getTime());
}

/** One-off removals: these start hours are not offered on that single date only. */
/** Rest days: nothing bookable. */
const REST_DAYS = ["2026-12-05", "2026-12-24", "2026-12-31"];

const REMOVED_HOURS: Record<string, number[]> = {
  "2026-12-25": [20, 21], // Christmas Day keeps only BFC 15:00–20:00
  "2026-12-11": [20, 21], // Fri 11.12 — Christmas Dinner instead
  "2026-11-19": [13, 14, 20], // Thu 19.11 — 13:00–15:00 and 20:00–21:00 removed
};

/** Monday of the week containing d — the calendar always starts on Monday (weekStartsOn: 1). */
function startOfWeekMonday(d: Date) {
  const x = startOfDay(d);
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
}

function startOfDay(d: Date) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

function fmtDay(d: Date, locale = "en-GB") {
  return d.toLocaleDateString(locale, { weekday: "long", day: "2-digit", month: "long" });
}

function fmtLongDay(d: Date) {
  return d.toLocaleDateString("en-GB", { weekday: "long", day: "2-digit", month: "long" });
}

function fmtTime(d: Date) {
  return d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
}

function endTime(slot: Slot) {
  return fmtTime(new Date(slot.start.getTime() + slot.duration * 60000));
}

/** Wall-clock hour in Berlin — the price grid and the group rules follow it. */
function berlinHourOf(d: Date) {
  return Number(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Berlin",
      hour: "2-digit",
      hour12: false,
    }).format(d),
  );
}

function Modal({ onClose, children }: { onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center">
      <Button
        aria-label="Close"
        onClick={onClose}
        className="absolute inset-0 bg-ink/60 backdrop-blur-sm"
      />
      <div className="relative w-full sm:max-w-lg max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-card border-2 border-ink/10 shadow-2xl p-5 sm:p-7">
        <Button
          onClick={onClose}
          className="absolute right-4 top-4 h-9 w-9 rounded-full bg-ink/5 grid place-items-center text-lg font-bold"
          aria-label="Close"
        >
          ×
        </Button>
        {children}
      </div>
    </div>
  );
}

/** One line of the after-booking recap: label on the left, value on the right. */
function ConfirmRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="shrink-0 text-ink/75">{label}</dt>
      <dd className="break-words text-right font-semibold">{value}</dd>
    </div>
  );
}

function BookPage() {
  const [clubFilter, setClubFilter] = useState<Venue | "all">("all");
  const whatsappLink = useWhatsAppLink();
  const navigate = useNavigate();
  const today = startOfDay(new Date());
  const [weekStart, setWeekStart] = useState<Date>(() => startOfWeekMonday(today));
  const [selectedSlot, setSelectedSlot] = useState<Slot | null>(null);
  const [campInfo, setCampInfo] = useState<Slot | null>(null);
  const [winterOpen, setWinterOpen] = useState(false);
  const [packOpen, setPackOpen] = useState(false);
  const [packTransferDate, setPackTransferDate] = useState(() => {
    const now = new Date();
    const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
    return local.toISOString().slice(0, 10);
  });
  const [packAmount, setPackAmount] = useState(String(PACK_PRICE));
  const [bookings, setBookings] = useState<PublicBooking[]>([]);
  const [pastBookings, setPastBookings] = useState<PublicBooking[]>([]);
  const pastRequest = useRef(0);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [cancelId, setCancelId] = useState<string | null>(null);
  const [cancelPassword, setCancelPassword] = useState("");
  const [cancelShowPassword, setCancelShowPassword] = useState(false);

  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [level, setLevel] = useState<Level>("beginner");
  const [photo, setPhoto] = useState<string | null>(null);

  // The calendar is reserved for students with an account.
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [unlocked, setUnlocked] = useState(false);
  const [myBookings, setMyBookings] = useState<MyBooking[]>([]);
  const [credits, setCredits] = useState<{ balance_cents: number; available_cents: number } | null>(null);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const packEmailLink = useMemo(
    () =>
      packProofEmailLink({
        transferDate: packTransferDate,
        firstName,
        lastName,
        amount: String(PACK_PRICE),
      }),
    [packTransferDate, firstName, lastName, packAmount],
  );

  const applyUser = (user: {
    email?: string | null;
    user_metadata?: Record<string, unknown>;
  } | null) => {
    if (!user) {
      setUnlocked(false);
      setMyBookings([]);
      return;
    }
    const meta = user.user_metadata ?? {};
    setFirstName((prev) => prev || String(meta['first_name'] ?? ""));
    setLastName((prev) => prev || String(meta['last_name'] ?? ""));
    setPhone((prev) => prev || String(meta['phone'] ?? ""));
    setEmail(user.email ?? "");
    setUnlocked(true);
  };

  // Admin: auto-access in the Lovable editor preview, or via the secret admin link cookie.
  const [adminView, setAdminView] = useState(false);
  const [coachView, setCoachView] = useState(false);
  useEffect(() => {
    const h = window.location.hostname;
    if (h.startsWith("id-preview--") || h === "localhost") setAdminView(true);
    isAdmin().then((r) => {
      if (!r.admin) return;
      setAdminView(true);
      setCoachView(true);
    }).catch(() => {});
  }, []);
  useEffect(() => {
    if (adminView && !checkingAuth) setUnlocked(true);
  }, [adminView, checkingAuth]);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      applyUser(data.session?.user ?? null);
      setCheckingAuth(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) => {
      applyUser(session?.user ?? null);
    });
    return () => sub.subscription.unsubscribe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadMyBookings = async () => {
    try {
      const rows = await listMyBookings({});
      setMyBookings(rows as MyBooking[]);
      setCredits(await getMyCredits({}));
    } catch {
      /* not signed in */
    }
  };

  /** Step 1: ask for the account password. */
  const cancelOne = (id: string) => {
    setCancelId(id);
    setCancelPassword("");
    setCancelShowPassword(false);
  };

  /** Step 2: cancel, password checked on the server. */
  const confirmCancel = async () => {
    if (!cancelId) return;
    if (!cancelPassword.trim()) {
      toast.error("Please enter your account password.");
      return;
    }
    const id = cancelId;
    setCancellingId(id);
    try {
      const res = (await cancelMyBooking({
        data: { id, password: cancelPassword },
      })) as { status: string };
      if (res.status === "cancelled" || res.status === "cancelled_due") {
        if (res.status === "cancelled_due") toast.info("Your spot is released. The session remains due unless another player takes your place.");
        else toast.success("Booking cancelled — a confirmation email is on its way.");
        setCancelId(null);
        setCancelPassword("");
      } else if (res.status === "bad_password") {
        toast.error("Wrong password. Only the account owner can cancel this booking.");
      } else if (res.status === "too_late") {
        toast.error("Too late: cancellation is only possible up to 48h before the session.");
        setCancelId(null);
      } else if (res.status === "already") {
        toast.info("This booking was already cancelled.");
        setCancelId(null);
      } else {
        toast.error("This booking doesn't belong to your account.");
        setCancelId(null);
      }
      await loadMyBookings();
      await loadBookings();
    } catch {
      toast.error("Couldn't cancel. Please try again.");
    } finally {
      setCancellingId(null);
    }
  };

  const signOut = async () => {
    await supabase.auth.signOut();
    setUnlocked(false);
    setMyBookings([]);
    toast.success("Signed out.");
    navigate({ to: "/" });
  };


  const [tournamentOpen, setTournamentOpen] = useState(false);
  const [dinnerOpen, setDinnerOpen] = useState(false);
  const tournamentSpots = useTournamentSpots();
  const days = useMemo(() => {
    const arr: Date[] = [];
    for (let i = 0; i < 14; i++) {
      const d = new Date(weekStart);
      d.setDate(d.getDate() + i);
      if (d.getTime() > SEASON_END.getTime()) break;
      arr.push(d);
    }
    return arr;
  }, [weekStart]);

  const nextWeekStart = useMemo(() => {
    const d = new Date(weekStart);
    d.setDate(d.getDate() + 7);
    return d;
  }, [weekStart]);

  const prevWeekStart = useMemo(() => {
    const d = new Date(weekStart);
    d.setDate(d.getDate() - 7);
    return d;
  }, [weekStart]);

  /** Historical names are coach-only and deliberately absent from the initial page load. */
  const goToWeek = (next: Date) => {
    setWeekStart(next);
    const request = ++pastRequest.current;
    setPastBookings([]);
    if (!coachView) return;

    const visibleEnd = new Date(next);
    visibleEnd.setDate(visibleEnd.getDate() + 14);
    const to = new Date(Math.min(visibleEnd.getTime(), today.getTime()));
    if (next.getTime() >= to.getTime()) return;

    void adminPastBookings({ data: { from: next.toISOString(), to: to.toISOString() } })
      .then((rows) => {
        if (pastRequest.current === request) setPastBookings(rows);
      })
      .catch(() => {
        if (pastRequest.current === request) toast.error("Couldn't load past bookings.");
      });
  };

  /** Monday of the week that contains the season's first day — the calendar never goes before it. */
  const FIRST_WEEK_START = useMemo(() => {
    const d = new Date(FIRST_OPEN_DAY);
    const daysSinceMonday = (d.getDay() + 6) % 7;
    d.setDate(d.getDate() - daysSinceMonday);
    return d;
  }, []);

  const loadBookings = async () => {
    setLoading(true);
    const { data, error } = await supabase.rpc("get_public_bookings", {
      from_ts: today.toISOString(),
    });
    if (error) {
      console.error(error);
      toast.error("Couldn't load the schedule. Try again in a moment.");
    } else {
      setBookings((data as PublicBooking[]) ?? []);
    }
    setLoading(false);
  };

  useEffect(() => {
    loadBookings();
    if (unlocked) loadMyBookings();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unlocked]);

  const participantsFor = (slot: Slot): PublicBooking[] => [...bookings, ...pastBookings].filter(
      (b) =>
        new Date(b.starts_at).getTime() === slot.start.getTime() &&
        (b.venue ?? "alemannia") === slot.venue,
    );

  const isFull = (slot: Slot) => participantsFor(slot).length >= MAX_PER_SLOT;
  const isPast = (slot: Slot) => !canJoin(slot.start.getTime(), 0);

  const openSlot = (slot: Slot) => {
    if (slot.camp) {
      setCampInfo(slot);
      return;
    }
    if (!unlocked) {
      toast.error("Sign in to book this slot — use the sign-in button above the calendar.");
      return;
    }
    if (!canJoin(slot.start.getTime(), participantsFor(slot).length)) return;
    const first = participantsFor(slot)[0];
    if (first && !compatibleLevels(level, first.level)) setLevel(first.level);
    if (slot.level !== "open") setLevel(slot.level);
    setSelectedSlot(slot);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSlot) return;
    setSubmitting(true);
    try {
      const res = (await createBooking({
        data: {
          starts_at: selectedSlot.start.toISOString(),
          level,
          venue: selectedSlot.venue,
          first_name: firstName.trim(),
          last_name: lastName.trim(),
          email: email.trim(),
          phone: phone.trim(),
          photo_url: photo,
          duration: selectedSlot.duration,
          camp: Boolean(selectedSlot.camp),
          non_member: false,
        },
      })) as { confirmed?: boolean; count?: number };
      const slot = selectedSlot;
      const priceOpts = {
        venue: slot.venue,
        hour: berlinHourOf(slot.start),
        nonMember: false,
        duration: slot.duration,
        outdoor: slotOutdoor(slot),
        ymd: ymd(slot.start),
      };
      setConfirmation({
        start: slot.start,
        duration: slot.duration,
        venue: slot.venue,
        level,
        indoor: slot.indoor,
        camp: Boolean(slot.camp),
        confirmed: Boolean(res.confirmed),
        count: res.count ?? 1,
        min: groupMin(slot.start),
        paidFromCredits: (credits?.available_cents ?? 0) >= maxSessionPriceCents(priceOpts),
        priceFromCents: sessionPriceCents({ ...priceOpts, players: 4 }),
        priceToCents: maxSessionPriceCents(priceOpts),
      });
      setSelectedSlot(null);
      await loadBookings();
      await loadMyBookings();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      toast.error(
        msg.includes("fully booked")
          ? "Sorry, this slot just got fully booked."
          : msg.includes("BOOKING_CLOSED") ? "Bookings close 3 hours before the session."
          : msg.includes("LEVEL_MISMATCH") ? "Please join a group of your level. Intermediate and Advanced can train together."
          : msg.includes("ALREADY_BOOKED") ? "You have already booked this slot."
          : msg.includes("LONE_TOO_LATE") ? "Less than 24 hours before the session, you can only join a group that already has a player."
          : msg.includes("SLOT_CANCELLED") ? "This session was cancelled because there were not enough players."
          : "Something went wrong. Please try again.",
      );
    } finally {
      setSubmitting(false);
    }
  };






  const inputCls =
    "w-full min-w-0 px-4 py-3 rounded-2xl bg-background border-2 border-ink/10 focus:border-violet outline-none transition";

  return (
    <main className="booking-page relative min-h-screen text-left bg-background">
      {/* NAV */}
      <header className="sticky top-0 z-50 backdrop-blur-md bg-background/70 border-b border-border">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
          <Link to="/" className="flex min-w-0 items-center gap-2 font-display text-base sm:text-2xl uppercase leading-tight">
            <span
              className="inline-block w-7 h-7 shrink-0 rounded-full bg-muted ball-spin shadow-inner"
              style={{ boxShadow: "inset -4px -4px 0 oklch(0.77 0.17 100)" }}
            />
            <span className="min-w-0 break-words">Youpi Tennis Club</span>
          </Link>
          <div className="col-span-2 flex min-w-0 flex-wrap items-center justify-end gap-2 sm:col-span-1 sm:shrink-0 sm:flex-nowrap">
            {unlocked && (
              <span
                title={email}
                className="inline-flex min-w-0 max-w-full items-center gap-2 px-3 py-2 rounded-full border-2 border-violet/40 bg-muted text-xs sm:max-w-[14rem] sm:text-sm font-semibold"
              >
                <span className="relative flex h-2.5 w-2.5 shrink-0">
                  <span className="absolute inline-flex h-full w-full rounded-full bg-violet opacity-60 animate-ping" />
                  <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-violet" />
                </span>
                <span className="min-w-0 break-all">
                  {firstName?.trim() || email.split("@")[0] || "Connected"}
                </span>
              </span>
            )}
            {unlocked && (
              <Button
                onClick={signOut}
                className="shrink-0 px-3 py-2.5 rounded-full border-2 border-ink/15 text-sm font-semibold hover:bg-ink/5 transition"
              >
                Sign out
              </Button>
            )}
            <Link
              to="/"
              className="shrink-0 px-4 py-2.5 rounded-full border-2 border-ink/15 text-sm font-semibold hover:bg-muted transition"
            >
              ← Back
            </Link>
          </div>

        </div>
      </header>

      <section className="max-w-6xl mx-auto px-5 sm:px-6 pt-8 pb-6">
        <h1 className="font-display text-3xl sm:text-5xl leading-tight break-words">🎾 Book your tennis session</h1>
        <div className="mt-5 space-y-2 rounded-lg border-2 border-book-callout bg-book-callout-surface p-4 sm:p-6 text-base sm:text-lg leading-relaxed text-ink">
          <p>👆 Pick a time slot, choose your level, book.</p>
          <p className="mt-2">✅ <WithIcons text="Your session is confirmed by email as soon as 2 players of your level have joined (max. 4)." /></p>
          <p className="mt-2">💸 The more players join, the lower the price per person.</p>
          <p className="mt-2 font-bold">⏰ {CANCELLATION_POLICY}</p>
          <p className="text-sm">{PARTNER_CANCELLATION_NOTE}</p>
          <p className="font-bold">⭐ Urban Sports Club or Wellhub member? Just book here and check in on site: €7 off.</p>
          <p>Private lesson, booking problem or any other question? <a href={whatsappLink} onClick={handleWhatsAppClick} target="_blank" rel="noopener" className="inline-flex min-h-11 items-center gap-1 font-semibold underline"><WhatsAppIcon className="text-[#25D366]" />WhatsApp</a> or <a href="mailto:youpitennisclub@gmail.com?subject=Tennis%20lessons" className="inline-flex min-h-11 items-center gap-1 font-semibold underline"><EmailIcon className="text-clay" />email me</a></p>
        </div>
        <fieldset className="mt-5"><legend className="mb-2 font-semibold">Your level</legend>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {(["total_beginner", "beginner", "intermediate", "advanced"] as Level[]).map(lv => (
              <Button key={lv} type="button" onClick={() => setLevel(lv)} aria-pressed={level === lv} className={`min-h-12 h-auto whitespace-normal rounded-lg border-2 px-3 py-3 ${LEVEL_STYLE[lv]} ${level === lv ? "ring-2 ring-ink ring-offset-2" : "opacity-85"}`}>{LEVEL_LABEL[lv]}</Button>
            ))}
          </div>
        </fieldset>
        <fieldset className="mt-5"><legend className="mb-2 font-semibold">Club</legend>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={() => setClubFilter("all")} aria-pressed={clubFilter === "all"}>Both clubs</Button>
            {(["alemannia", "longline"] as Venue[]).map(v => <Button key={v} type="button" onClick={() => setClubFilter(v)} aria-pressed={clubFilter === v} className={`min-h-11 rounded-lg ${VENUE_STYLE[v]} ${clubFilter === v ? "ring-2 ring-ink ring-offset-2" : ""}`}>{VENUE_LABEL[v]}</Button>)}
          </div>
        </fieldset>

      </section>

      {/* SIGN-IN GATE — students must sign in to see the calendar */}
      {!unlocked && !checkingAuth && (
        <section className="max-w-6xl mx-auto px-5 sm:px-6 pb-16">
          <div className="rounded-3xl bg-card border-2 border-ink p-5 sm:p-6 shadow-lg grid gap-3 sm:flex sm:items-center sm:justify-between">
            <div className="min-w-0">
              <h2 className="font-display text-xl sm:text-2xl uppercase break-words">
                Sign in to see the calendar
              </h2>
              <p className="text-muted-foreground text-sm mt-1 break-words">
                The booking calendar is reserved for students with an account. You stay signed in on this device.
              </p>
            </div>
            <Link
              to="/auth"
              className="shrink-0 px-6 py-3.5 rounded-2xl bg-violet text-violet-foreground font-semibold text-center hover:opacity-90 transition"
            >
              Sign in / Create my account 🎾
            </Link>
          </div>
        </section>
      )}

      {unlocked && (
      <>
          {/* CALENDAR */}
          <section id="calendar" className="max-w-6xl mx-auto px-5 sm:px-6 pb-16">
            <div className="grid gap-3 mb-4 md:flex md:items-end md:justify-between">
              <div className="min-w-0">
                <h2 className="font-display text-xl sm:text-2xl uppercase break-words">
                  Available slots{" "}
                  <span className="text-muted-foreground text-base normal-case">(Winter season)</span>
                </h2>
                <div className="mt-3 flex flex-wrap gap-2" aria-label="Club legend">{(["alemannia", "longline"] as Venue[]).map(v => <span key={v} className={`rounded-full px-3 py-2 font-semibold ${VENUE_STYLE[v]}`}>{VENUE_LABEL[v]}</span>)}</div>
              </div>
              <div className="flex gap-2 shrink-0">
                <Button
                  onClick={() => {
                    if (prevWeekStart.getTime() < FIRST_WEEK_START.getTime()) return;
                    goToWeek(prevWeekStart);
                  }}
                  className="flex-1 md:flex-none px-4 py-2.5 rounded-full border-2 border-ink/15 text-sm font-semibold disabled:opacity-40 hover:bg-muted transition"
                  disabled={prevWeekStart.getTime() < FIRST_WEEK_START.getTime()}
                >
                  ← Previous
                </Button>
                <Button
                  onClick={() => {
                    if (nextWeekStart.getTime() > SEASON_END.getTime()) return;
                    goToWeek(nextWeekStart);
                  }}
                  className="flex-1 md:flex-none px-4 py-2.5 rounded-full border-2 border-ink/15 text-sm font-semibold hover:bg-muted transition disabled:opacity-40"
                  disabled={nextWeekStart.getTime() > SEASON_END.getTime()}
                >
                  Next →
                </Button>
              </div>
            </div>

            <p className="mb-2 text-xs text-muted-foreground">All times are shown in Berlin time (Europe/Berlin).</p>
            {dinnerOpen && (
              <div role="dialog" aria-modal="true" aria-label="Christmas Dinner at BFC Alemannia" className="fixed inset-0 z-50 flex items-center justify-center bg-ink/50 p-4" onClick={() => setDinnerOpen(false)}>
                <div className="w-full max-w-md rounded-2xl border-2 border-destructive bg-card p-6 text-ink" onClick={(e) => e.stopPropagation()}>
                  <h2 className="text-xl font-display uppercase text-destructive">🎄 Christmas Dinner at BFC Alemannia</h2>
                  <p className="mt-1 font-semibold">Friday, December 11, 2026 · 18:00–21:00</p>
                  <p className="mt-3">Open to everyone! Interested? Contact me. Please reserve your buffet menu in advance if possible.</p>
                  <div className="mt-5 flex flex-wrap gap-2">
                    <Button asChild><Link to="/contact">Contact me</Link></Button>
                    <Button type="button" variant="outline" onClick={() => setDinnerOpen(false)}>Close</Button>
                  </div>
                </div>
              </div>
            )}
            {tournamentOpen && <TournamentModal onClose={() => { setTournamentOpen(false); tournamentSpots.refresh(); }} />}
            {loading ? (
              <div className="py-16 text-muted-foreground">Loading schedule…</div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-3 xl:gap-2">
                {days.map((day) => {
                  const slots = buildSlotsForDate(day).filter(slot => (clubFilter === "all" || slot.venue === clubFilter));
                  const isToday = day.toDateString() === new Date().toDateString();
                  const outdoor = isOutdoorDay(day);
                  return (
                    <div
                      key={day.toISOString()}
                      className="min-w-0 bg-card"
                    >
                      <div className="sticky top-24 z-10 bg-background px-3 py-2 sm:py-4 font-bold border-b border-border sm:static">{fmtDay(day)}</div>
                      <div className="p-1.5 sm:p-2.5 flex flex-col gap-1.5 sm:gap-2">
                        {slots.length === 0 ? (ymd(day) === "2027-01-30" ? null :
                          <div className="text-sm text-muted-foreground px-2 py-3">Rest day</div>
                        ) : (
                          slots.map((slot) => {
                            const parts = participantsFor(slot);
                            const full = isFull(slot);
                            const past = isPast(slot);
                            return (
                              <Button
                                key={`${slot.start.toISOString()}-${slot.venue}-${slot.camp ? "camp" : "lesson"}`}
                                type="button" variant="outline" onClick={() => openSlot(slot)} disabled={full || past}
                                className={`block h-auto w-full min-w-0 whitespace-normal rounded-lg border border-l-4 bg-card px-2.5 py-2.5 sm:px-3 sm:py-4 text-left text-ink ${past ? "disabled:opacity-55" : "disabled:opacity-100"} ${slot.venue === "alemannia" ? "border-l-book-club-blue" : "border-l-book-club-teal"}`}
                              >
                                <div className="font-bold text-lg xl:text-base">{fmtTime(slot.start)}–{endTime(slot)}</div>
                                <div className="mt-2 flex flex-wrap gap-2"><span className={`rounded-full px-2 py-1 font-semibold ${VENUE_STYLE[slot.venue]}`}>{VENUE_LABEL[slot.venue]}</span><span className="rounded bg-muted px-2 py-1 text-muted-foreground">{slotOutdoor(slot) ? "☀️ Outdoor" : "🌙 Indoor"}</span></div>
                                {parts[0] && !compatibleLevels(level, parts[0].level) && <div className="mt-1 sm:mt-2 font-semibold">{LEVEL_LABEL[parts[0].level]}</div>}
                                <p className="mt-1 sm:mt-2 font-normal text-muted-foreground">{parts.length === 0 ? "0/4 players 👥" : parts.length === 1 ? "⏳ 1/4 · waiting for 1 more" : parts.length === 4 ? "🔒 Full · 4/4" : `✅ Confirmed · ${parts.length}/4`}</p>
                                <div className="mt-2 sm:mt-3 flex flex-wrap gap-1 sm:gap-2">
                                  {parts.map((p,i) => <span key={i} title={LEVEL_LABEL[p.level]} aria-label={`${playerLabel(p.first_name,p.last_initials)} — ${LEVEL_LABEL[p.level]}`} className={`max-w-full rounded-full border px-2 py-1 sm:px-3 sm:py-1.5 font-semibold break-words ${LEVEL_STYLE[p.level]}`}>{playerLabel(p.first_name,p.last_initials)}</span>)}
                                  <span className="sm:hidden self-center font-normal text-muted-foreground">{MAX_PER_SLOT-parts.length > 0 ? `${MAX_PER_SLOT-parts.length} places left` : ""}</span>
                                  {Array.from({length: Math.max(0, MAX_PER_SLOT-parts.length)},(_,i) => <span key={`free-${i}`} className="hidden sm:inline rounded-full border border-dashed border-border bg-muted px-3 py-1.5 font-normal text-muted-foreground">free spot</span>)}
                                </div>
                              </Button>
                            );
                          })
                        )}

                      {(COACH_EVENTS[ymd(day)] ?? []).map((ev, evIndex) => ev.kind === "dinner" ? (
                        <button
                          key={`coach-${evIndex}`}
                          type="button"
                          onClick={() => setDinnerOpen(true)}
                          className="rounded-2xl border-2 border-destructive bg-destructive/15 px-3.5 py-3 text-left text-destructive"
                        >
                          <div className="text-base font-semibold sm:text-lg">{ev.time}</div>
                          <div className="mt-1 text-xs font-bold uppercase tracking-wide">🎄 {ev.title}</div>
                        </button>
                      ) : ev.red ? (
                        <button
                          key={`coach-${evIndex}`}
                          type="button"
                          onClick={() => setTournamentOpen(true)}
                          className="min-h-[24rem] rounded-2xl border-2 border-destructive bg-destructive/15 px-3.5 py-3 text-left text-destructive"
                        >
                          <div className="text-base font-semibold sm:text-lg">{ev.time}</div>
                          <div className="mt-1 text-xs font-bold uppercase tracking-wide">🎾 {ev.title} 🔥</div>
                          <div className="mt-1 text-xs font-semibold">{tournamentSpots.left}/{TOURNAMENT_CAPACITY} spots left</div>
                          <div className="mt-3 flex flex-wrap gap-1">
                            {tournamentSpots.players.map((p, i) => <span key={i} className="rounded-full border border-destructive/40 bg-card px-2 py-1 text-xs font-semibold text-ink">{playerLabel(p.first_name, p.last_initial)}</span>)}
                            {Array.from({ length: Math.max(0, tournamentSpots.left) }, (_, i) => <span key={`t-${i}`} className="rounded-full border border-dashed border-destructive/40 px-2 py-1 text-xs text-destructive/80">free</span>)}
                          </div>
                        </button>
                      ) : (
                        <div
                          key={`coach-${evIndex}`}
                          className={`rounded-2xl border-2 px-3.5 py-3 text-left ${ev.red ? "border-destructive bg-destructive/15 text-destructive" : "border-dashed border-ink/25 bg-ink/5"}`}
                        >
                          <div className="min-w-0 break-words text-base sm:text-lg font-semibold">
                            {ev.time}
                          </div>
                          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span className={`min-w-0 break-words text-xs font-bold uppercase tracking-wide ${ev.red ? "text-destructive" : "text-ink/80"}`}>
                              {ev.title}
                            </span>
                            {ev.level && ev.level !== "open" && (
                              <span
                                className={`inline-flex items-center rounded-full border-2 px-2 py-0.5 text-[11px] font-semibold leading-snug ${LEVEL_STYLE[ev.level]}`}
                              >
                                {LEVEL_LABEL[ev.level]}
                              </span>
                            )}
                          </div>
                          {ev.players.length > 0 && <div className="mt-2 flex flex-wrap gap-1.5">
                            {ev.players.map((p, pIndex) => (
                              <span
                                key={pIndex}
                                className={`inline-flex items-center rounded-full border-2 px-2.5 py-1 text-sm font-semibold leading-snug ${
                                  ev.level && p !== "?"
                                    ? LEVEL_STYLE[ev.level]
                                    : "bg-ink/5 text-ink/60 border-ink/15"
                                }`}
                              >
                                {p}
                              </span>
                            ))}
                          </div>}
                          {ev.note && (
                            <div className="mt-2 break-words text-xs leading-snug text-ink/70">
                              {ev.note}
                            </div>
                          )}
                        </div>
                      ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            <div className="mt-6">
              <div className="flex gap-2 shrink-0 justify-center">
                <Button
                  onClick={() => {
                    if (prevWeekStart.getTime() < FIRST_WEEK_START.getTime()) return;
                    goToWeek(prevWeekStart);
                  }}
                  className="flex-1 md:flex-none px-4 py-2.5 rounded-full border-2 border-ink/15 text-sm font-semibold disabled:opacity-40 hover:bg-muted transition"
                  disabled={prevWeekStart.getTime() < FIRST_WEEK_START.getTime()}
                >
                  ← Previous
                </Button>
                <Button
                  onClick={() => {
                    if (nextWeekStart.getTime() > SEASON_END.getTime()) return;
                    goToWeek(nextWeekStart);
                  }}
                  className="flex-1 md:flex-none px-4 py-2.5 rounded-full border-2 border-ink/15 text-sm font-semibold hover:bg-muted transition disabled:opacity-40"
                  disabled={nextWeekStart.getTime() > SEASON_END.getTime()}
                >
                  Next →
                </Button>
              </div>
            </div>

            {adminView && <AdminCredits />}

            {/* MY BOOKINGS */}
            {unlocked && (
            <div id="my-bookings" className="mt-10 border-t border-border pt-8">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="font-display text-xl sm:text-2xl uppercase">📅 My bookings</h3>
                <Button
                  type="button"
                  onClick={signOut}
                  className="px-4 py-2.5 rounded-full border-2 border-ink/15 text-sm font-semibold hover:bg-muted transition"
                >
                  Sign out
                </Button>
              </div>
              {(credits?.balance_cents ?? 0) > 0 && (
              <div className="mt-4 flex flex-wrap items-baseline gap-x-3 gap-y-1 rounded-2xl bg-muted border-2 border-ink/10 px-4 py-3">
                <span className="font-display text-sm uppercase">💳 Credit balance</span>
                <span className="font-display text-2xl">€{((credits?.balance_cents ?? 0) / 100).toFixed(2)}</span>
                {credits && credits.available_cents !== credits.balance_cents && (
                  <span className="text-xs text-muted-foreground">
                    €{(credits.available_cents / 100).toFixed(2)} free — the rest is held for sessions waiting for their group
                  </span>
                )}
                <span className="basis-full text-xs text-muted-foreground">
                  The exact price is taken from your balance when your group is confirmed, and given back if you cancel in time.
                </span>
              </div>
              )}
              <p className="mt-2 text-sm text-muted-foreground">
                {CANCELLATION_POLICY} {PARTNER_CANCELLATION_NOTE}
              </p>
              {myBookings.length === 0 ? (
                <p className="mt-4 text-sm text-muted-foreground">No upcoming booking yet.</p>
              ) : (
                <ul className="mt-4 grid gap-2">
                  {myBookings.map((b) => (
                    <li
                      key={b.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-ink/10 px-4 py-3"
                    >
                      <span className="font-semibold">
                        {new Date(b.starts_at).toLocaleString("en-GB", {
                          weekday: "long",
                          day: "2-digit",
                          month: "long",
                          hour: "2-digit",
                          minute: "2-digit",
                          timeZone: "Europe/Berlin",
                        })}{" "}
                        <span className="text-xs font-normal text-muted-foreground">(Berlin time)</span>
                        <span className={`ml-2 inline-flex items-center gap-1.5 rounded-full border-2 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${VENUE_STYLE[b.venue ?? "alemannia"]}`}>
                          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-background" />
                          {VENUE_LABEL[b.venue ?? "alemannia"]}
                        </span>
                        <span className="ml-2 text-xs uppercase tracking-wide text-muted-foreground">
                          {LEVEL_LABEL[b.level]}
                        </span>
                      </span>
                      <Button
                        type="button"
                        disabled={cancellingId === b.id || b.cancelled}
                        onClick={() => cancelOne(b.id)}
                        className="px-4 py-2.5 rounded-full bg-destructive text-destructive-foreground text-sm font-semibold hover:opacity-90 transition disabled:opacity-40"
                      >
                        {cancellingId === b.id
                          ? "Cancelling…"
                          : b.cancelled ? "Spot released — payment due" : b.cancellable
                            ? "Cancel"
                            : "Cancel — payment due"}
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            )}





          </section>
        </>
      )}

        <section className="max-w-6xl mx-auto px-5 sm:px-6 pb-10"><div className="rounded-lg border border-border bg-card p-5 sm:p-6">
          <h2 className="font-display text-xl sm:text-2xl uppercase break-words flex items-center gap-3">
            <span aria-hidden="true">🎁</span>
            €{PACK_PRICE} Credit Pack
          </h2>
          <p className="mt-3">More freedom, more tennis: prepay €200 of sessions for the next 3 months. 🎾</p>
          <div className="mt-3">
          <ul className="mt-3 grid gap-2 text-sm text-ink/80">
            <li className="break-words">
              <span aria-hidden="true">📅</span> <b className="text-ink">Plan ahead</b> — organize
              your tennis for the next 3 months.
            </li>
            <li className="break-words">
              <span aria-hidden="true">🔄</span> <b className="text-ink">Stay flexible</b> — use
              your credits whenever it suits you.
            </li>
            <li className="break-words">
              <span aria-hidden="true">🎾</span> <b className="text-ink">Play regularly</b> — keep
              your spot and stay connected with your group.
            </li>
            <li className="break-words">
              <span aria-hidden="true">😌</span> <b className="text-ink">Keep it simple</b> — pay
              once and enjoy a ready-to-use tennis budget.
            </li>
          </ul>
          <p className="mt-3 text-sm sm:text-base font-semibold text-ink break-words">
            Pay once. Plan ahead. Play more.
          </p>
          <div className="mt-5 border-t border-border pt-5">
            <div className="font-display text-base sm:text-lg uppercase tracking-wide text-ink break-words">
              Conditions
            </div>
            <div className="mt-2 h-px w-full bg-ink/10" aria-hidden="true" />
            <ul className="mt-3 grid gap-4 sm:gap-3 text-sm sm:text-base leading-relaxed text-ink/90">
              <li className="grid min-w-0 grid-cols-[1.6rem_minmax(0,1fr)] items-start gap-2 break-words">
                <span aria-hidden="true" className="text-lg leading-none">✅</span>
                <span>Valid for <b className="text-ink">3 months (90 days)</b>.</span>
              </li>
              <li className="grid min-w-0 grid-cols-[1.6rem_minmax(0,1fr)] items-start gap-2 break-words">
                <span aria-hidden="true" className="text-lg leading-none">⏳</span>
                <span>
                  Urban Sports Club members: validity is extended to{" "}
                  <b className="text-ink">4 months (120 days)</b>.
                </span>
              </li>
              <li className="grid min-w-0 grid-cols-[1.6rem_minmax(0,1fr)] items-start gap-2 break-words">
                <span aria-hidden="true" className="text-lg leading-none">⚠️</span>
                <span>
                  Unused credits expire at the end of the validity period and are{" "}
                  <b className="text-ink">non-refundable</b>.
                </span>
              </li>
              <li className="grid min-w-0 grid-cols-[1.6rem_minmax(0,1fr)] items-start gap-2 break-words">
                <span aria-hidden="true" className="text-lg leading-none">🩹</span>
                <span>
                  Exception: in the event of an exceptional injury, a{" "}
                  <b className="text-ink">medical certificate</b> is required.
                </span>
              </li>
              <li className="grid min-w-0 grid-cols-[1.6rem_minmax(0,1fr)] items-start gap-2 break-words">
                <span aria-hidden="true" className="text-lg leading-none">⭐</span>
                <span>
                  The <b className="text-ink">€7 Urban Sports Club discount</b> still applies — it
                  is deducted after each session, once your check-in has been validated on site.
                </span>
              </li>
            </ul>
          </div>
          <p className="mt-5 font-display text-lg sm:text-xl uppercase text-ink break-words">
            Ready to play?
          </p>
          <div className="mt-4 grid gap-2 sm:max-w-md">
            <Button
              type="button"
              onClick={() => setPackOpen(true)}
              className="w-full min-w-0 px-6 py-4 rounded-2xl bg-violet text-violet-foreground font-display text-lg uppercase tracking-wide hover:opacity-90 transition inline-flex items-center justify-center gap-2"
            >
              <span aria-hidden="true">🎾</span>
              Buy the €{PACK_PRICE} Credit Pack
            </Button>
            <a
              href={whatsappLink}
              onClick={handleWhatsAppClick}
              target="_blank"
              rel="noopener"
              className="w-full min-w-0 px-4 py-2.5 rounded-2xl border-2 border-ink text-center text-sm font-semibold hover:bg-muted transition inline-flex items-center justify-center gap-2"
            >
              Questions about the pack?{" "}
              <span className="inline-flex items-center gap-1">
                <WhatsAppIcon className="text-[#25D366]" /> WhatsApp me
              </span>

            </a>
          </div>
          </div>
        </div></section>

      <div className="max-w-6xl mx-auto px-5 sm:px-6 pb-10"><a href="mailto:youpitennisclub@gmail.com?subject=Tennis%20lessons" className="inline-flex min-h-11 items-center gap-1.5 font-semibold"><EmailIcon className="text-clay" /> Questions? Contact me by email</a></div>
      {/* WINTER MODAL */}
      {winterOpen && (
        <Modal onClose={() => setWinterOpen(false)}>
          <h3 className="font-display text-2xl uppercase mb-3 pr-10">
            Winter season — bookings open
          </h3>
          <div className="space-y-3 text-sm sm:text-base text-muted-foreground">
            <p>
              <b className="text-ink">From October to end of March</b> — indoor 1-hour group
              sessions at <b className="text-ink">BFC Alemannia</b> and <b className="text-ink">TC Longline</b>.
            </p>
            <p>
              Book directly in the calendar. Any question? Get in touch.
            </p>
          </div>
          <div className="mt-5 grid gap-2">
            <a
              href={whatsappLink}
              onClick={handleWhatsAppClick}
              target="_blank"
              rel="noopener"
              className="px-6 py-4 text-center rounded-2xl bg-violet text-violet-foreground font-semibold hover:opacity-90 transition inline-flex items-center justify-center gap-2"
            >
              <WhatsAppIcon className="text-xl" />
              +49 176 45689622 · WhatsApp preferred
            </a>
            <a
              href="mailto:youpitennisclub@gmail.com?subject=Winter%20season"
              className="px-6 py-4 text-center rounded-2xl border-2 border-ink/15 font-semibold hover:bg-muted transition"
            >
              <EmailIcon className="text-clay" /> Send an email
            </a>
          </div>
        </Modal>
      )}

      {/* PACK 200 € MODAL */}
      {packOpen && (
        <Modal onClose={() => setPackOpen(false)}>
          <div className="text-xs font-bold uppercase tracking-widest text-violet mb-2">
            €{PACK_PRICE} Credit Pack
          </div>
          <h3 className="font-display text-2xl sm:text-3xl uppercase leading-tight pr-10 break-words">
            Buy your credits
          </h3>
          <div className="font-display text-3xl sm:text-4xl mt-1">€{PACK_PRICE}</div>
          <p className="mt-3 text-sm sm:text-base text-muted-foreground break-words">
            <b className="text-ink">€{PACK_PRICE} in credits</b> to spend on your sessions. Three
            quick steps: pay, tell me, then book in the calendar.
          </p>

          <div className="mt-4 rounded-2xl bg-muted border-2 border-ink/10 p-4">
            <div className="font-display text-sm uppercase mb-2">1 · Pay by bank transfer</div>
            <div className="text-xs text-muted-foreground">Recipient</div>
            <div className="text-sm font-semibold break-words">{PACK_ACCOUNT_HOLDER}</div>
            <div className="mt-2 text-xs text-muted-foreground">IBAN</div>
            <div className="text-sm font-semibold break-all">{PACK_IBAN}</div>
            <div className="text-sm font-semibold break-all">N26</div>
            <div className="mt-1 text-xs text-muted-foreground break-words">
              Amount <b className="text-ink">€{PACK_PRICE}</b> · use the reference below as the
              transfer comment:
            </div>
            <div className="mt-1 text-sm font-semibold break-words">
              {PACK_REFERENCE_HEAD}{" "}
              <span className="whitespace-nowrap">{PACK_REFERENCE_TAIL}</span>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <CopyNumberButton value={PACK_ACCOUNT_HOLDER} label="Copy recipient" />
              <CopyNumberButton value={PACK_IBAN} label="Copy IBAN" hint="to paste it into your banking app" />
              <CopyNumberButton
                value={PACK_REFERENCE}
                label="Copy reference"
                hint="as the transfer comment"
              />
            </div>
          </div>

          <div className="mt-3 rounded-2xl bg-muted border-2 border-ink/10 p-4">
            <div className="font-display text-sm uppercase mb-2"><EmailIcon className="text-clay" /> 2 · Send the proof by email</div>
            <p className="text-sm text-muted-foreground break-words">
              <WithIcons text="Check your details below, then attach your transfer confirmation in your email app. I will load your credits after receiving it." />
            </p>
            <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="grid gap-1 text-xs font-semibold">
                Transfer date
                <input
                  type="date"
                  value={packTransferDate}
                  onChange={(event) => setPackTransferDate(event.target.value)}
                  className="min-w-0 rounded-xl border-2 border-ink/15 bg-background px-3 py-2.5 text-sm font-normal"
                />
                <span className="text-[11px] font-normal text-muted-foreground">
                  As shown on your transfer
                </span>
              </label>
              <label className="grid gap-1 text-xs font-semibold">
                Amount (€)
                <input
                  type="text"
                  readOnly
                  aria-readonly="true"
                  value={String(PACK_PRICE)}
                  className="min-w-0 cursor-not-allowed rounded-xl border-2 border-ink/15 bg-muted px-3 py-2.5 text-sm font-normal"
                />
              </label>
              <label className="grid gap-1 text-xs font-semibold">
                Student first name
                <input
                  value={firstName}
                  onChange={(event) => setFirstName(event.target.value)}
                  className="min-w-0 rounded-xl border-2 border-ink/15 bg-background px-3 py-2.5 text-sm font-normal"
                />
              </label>
              <label className="grid gap-1 text-xs font-semibold">
                Student last name
                <input
                  value={lastName}
                  onChange={(event) => setLastName(event.target.value)}
                  className="min-w-0 rounded-xl border-2 border-ink/15 bg-background px-3 py-2.5 text-sm font-normal"
                />
              </label>
            </div>
            <div className="mt-3 grid gap-2">
              <a
                href={packEmailLink}
                className="px-6 py-4 text-center rounded-2xl bg-violet text-violet-foreground font-semibold hover:opacity-90 transition break-words"
              >
                <EmailIcon className="text-clay" /> Open the pre-filled email
              </a>
            </div>
          </div>

          <div className="mt-3 rounded-2xl bg-muted border-2 border-ink/10 p-4">
            <div className="font-display text-sm uppercase mb-2">3 · Book your sessions</div>
            {unlocked ? (
              <Button
                type="button"
                onClick={() => {
                  setPackOpen(false);
                  window.setTimeout(
                    () =>
                      document
                        .getElementById("calendar")
                        ?.scrollIntoView({ behavior: "smooth", block: "start" }),
                    60,
                  );
                }}
                className="w-full min-w-0 px-6 py-3.5 rounded-2xl bg-violet text-violet-foreground font-semibold hover:opacity-90 transition"
              >
                Open the calendar 🎾
              </Button>
            ) : (
              <Link
                to="/auth"
                onClick={() => setPackOpen(false)}
                className="block w-full min-w-0 px-6 py-3.5 text-center rounded-2xl bg-violet text-violet-foreground font-semibold hover:opacity-90 transition"
              >
                Sign in to book 🎾
              </Link>
            )}
          </div>

          <ul className="mt-4 grid gap-1.5 text-xs text-ink/70">
            <li className="break-words">
              <span aria-hidden="true">✅</span> Valid{" "}
              <b className="text-ink">3 months (90 days)</b> — 4 months (120 days) for Urban Sports
              Club members.
            </li>
            <li className="break-words">
              <span aria-hidden="true">⚠️</span> Unused credit after that is{" "}
              <b className="text-ink">lost and non-refundable</b>.
            </li>
            <li className="break-words">
              <span aria-hidden="true">🩹</span> Only exception: exceptional injury, proven by a{" "}
              <b className="text-ink">medical certificate</b>.
            </li>
            <li className="break-words">
              <span aria-hidden="true">💙</span> The{" "}
              <b className="text-ink">€7 Urban Sports Club discount</b> still applies — after each
              session, once your check-in is validated on site.
            </li>
          </ul>
        </Modal>
      )}

      {/* SUMMER CAMP MODAL */}
      {campInfo && (
        <Modal onClose={() => setCampInfo(null)}>
          <div className="text-xs font-bold uppercase tracking-widest text-destructive mb-2">
            Summer camp
          </div>
          <h3 className="font-display text-2xl sm:text-3xl uppercase mb-1 pr-10">
            Aug 17 + 18 + 20
          </h3>
          <div className="font-display text-xl mb-4">6:30–8:30 PM</div>
          <div className="space-y-3 text-sm sm:text-base text-muted-foreground">
            <p>
              I'm organising a <b className="text-ink">tennis camp with my best friend from
              France</b> 🇫🇷! He's been a <b className="text-ink">tennis coach for more than 10
              years</b> and is definitely more relaxed than me… 😅
            </p>
            <p>
              📅 <b className="text-ink">3 days between August 17 and 20</b>. Each session lasts 2
              hours, from 6:30 to 8:30 PM. We'll have groups of{" "}
              <b className="text-ink">4 to 6 students</b> with a similar level — total beginner,
              beginner, intermediate or advanced, depending on the participants. Capacity is limited, so
              it's first come, first served!
            </p>
            <div className="rounded-2xl bg-ink/5 p-4 text-ink">
              <div className="font-display uppercase mb-2">How it works</div>
              <ul className="space-y-1.5 text-sm">
                <li>🎾 2 hours per day, over 3 days</li>
                <li>🔄 Rotation between the 2 coaches — two coaching perspectives</li>
                <li>🎯 3 days, 3 topics: footwork, tactics &amp; technique every day</li>
                <li>🗣️ Coaching language: English (or French 😅)</li>
              </ul>
            </div>
            <div className="rounded-2xl bg-muted p-4 text-ink">
              <div className="font-display uppercase mb-2">Prices 💸</div>
              <ul className="space-y-1.5 text-sm">
                <li>👥 Group of 4: BFC Alemannia members €130 / non-members €150</li>
                <li>👥 Group of 6: BFC Alemannia members €100 / non-members €120</li>
                <li>💳 Payment in advance via PayPal: chaouchyoucef@yahoo.com</li>


              </ul>
            </div>
            <p>
              If you can't make all 3 days and I find a <b className="text-ink">substitute</b> of a
              similar level, you can give your spot to a friend or family member.
            </p>
          </div>
          <Button
            type="button"
            onClick={() => {
              const slot = campInfo;
              setCampInfo(null);
              setSelectedSlot(slot);
            }}
            className="mt-5 w-full px-7 py-4 rounded-2xl bg-violet text-violet-foreground font-semibold text-lg hover:opacity-90 transition"
          >
            Book my camp spot 🎾
          </Button>
        </Modal>
      )}

      {/* BOOKING MODAL */}
      {selectedSlot && (
        <Modal onClose={() => setSelectedSlot(null)}>
          <div className="text-xs font-bold uppercase tracking-widest text-violet mb-2">
            {selectedSlot.level === "open"
              ? "Open session — choose your level"
              : `${LEVEL_LABEL[selectedSlot.level]} group`}
          </div>
          <div className="font-display text-2xl sm:text-3xl uppercase leading-tight pr-10 break-words">
            {fmtLongDay(selectedSlot.start)}
          </div>
          <div className="font-display text-3xl sm:text-4xl mt-1">
            {fmtTime(selectedSlot.start)}–{endTime(selectedSlot)}
          </div>
          <div
            className={`mt-3 inline-flex max-w-full items-center gap-2 rounded-full border-2 px-3 py-1 text-xs font-bold uppercase tracking-wide ${VENUE_STYLE[selectedSlot.venue]}`}
          >
            <span className="h-2 w-2 shrink-0 rounded-full bg-background" />
            {VENUE_LABEL[selectedSlot.venue]}
          </div>
          {selectedSlot.indoor && (
            <div className="mt-2 flex w-fit items-center gap-2 rounded-full border-2 border-ink bg-ink/10 px-3 py-1.5 font-display text-xs font-bold uppercase tracking-[0.2em] text-ink">
              <span aria-hidden="true">🌙</span> INDOOR
            </div>
          )}
          <div className="mt-2 text-sm text-muted-foreground">
            {selectedSlot.duration} minutes ·{" "}
            {participantsFor(selectedSlot).length}/{MAX_PER_SLOT} students
          </div>

          <div className="mt-4 rounded-2xl bg-muted border-2 border-ink/10 p-4">
            <div className="font-display text-sm uppercase mb-2">
              Price · {selectedSlot.camp ? "3 days camp" : `${selectedSlot.duration} min`}
            </div>
            {selectedSlot.camp ? (
              <ul className="space-y-1 text-sm">
                <li className="flex justify-between gap-3">
                  <span>Group of 4</span>
                  <span className="font-display shrink-0">€130 members / €150</span>
                </li>
                <li className="flex justify-between gap-3">
                  <span>Group of 6</span>
                  <span className="font-display shrink-0">€100 members / €120</span>
                </li>
              </ul>
            ) : (
              (() => {
                const r = ratesFor(
                  selectedSlot.venue,
                  Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Berlin", hour: "2-digit", hour12: false }).format(selectedSlot.start)),
                  slotOutdoor(selectedSlot),
                  ymd(selectedSlot.start),
                );
                return (
                  <>
                    <div className="text-xs text-ink/60 mb-1">{VENUE_LABEL[selectedSlot.venue]} · {r.period}</div>
                    <ul className="space-y-1 text-sm">
                      {r.rates.map((x) => (
                        <li key={x.n} className="flex justify-between gap-3">
                          <span className="text-ink/70">{x.n}</span>
                          <span className="font-display shrink-0">{x.p} / pers</span>
                        </li>
                      ))}
                    </ul>
                    <div className="mt-3 border-t border-ink/10 pt-3">
                      <div className="flex items-center gap-3">
                        <img
                          src={wellhubLogoAsset.url}
                          alt="Wellhub"
                          className="h-5 w-auto max-w-[6.5rem] object-contain"
                        />
                        <span className="text-xs font-bold text-ink/45">+</span>
                        <img
                          src={urbanSportsClubLogoAsset.url}
                          alt="Urban Sports Club"
                          className="h-7 w-auto max-w-[7.5rem] object-contain"
                        />
                      </div>
                      <div className="mt-2 text-sm font-bold text-destructive">
                        €{PARTNER_DISCOUNT} discount per person
                      </div>
                      <div className="mt-0.5 text-xs text-ink/60">
                        Classic plan or higher · valid at both clubs · max. 4 sessions/month
                      </div>
                    </div>
                  </>
                );
              })()
            )}
          </div>

          {!selectedSlot.camp && (() => {
            const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Berlin", hour: "2-digit", hour12: false }).format(selectedSlot.start));
            const need = maxSessionPriceCents({ venue: selectedSlot.venue, hour, nonMember: false, duration: selectedSlot.duration, outdoor: slotOutdoor(selectedSlot), ymd: ymd(selectedSlot.start) });
            const avail = credits?.available_cents ?? 0;
            if (avail === 0) return null;
            return (
              <div className="mt-4 rounded-2xl border-2 border-ink/10 p-4 text-sm">
                <div className="flex justify-between gap-3">
                  <span className="text-ink/70">Your credits available</span>
                  <span className="font-display">€{(avail / 100).toFixed(2)}</span>
                </div>
                <div className="mt-1 text-xs text-ink/60">
                  {avail >= need
                    ? "The price will be taken from your credits when your group is confirmed."
                    : "No pack needed: you can book now and pay after the session."}
                </div>
              </div>
            );
          })()}

          <p className="mt-4 text-sm text-muted-foreground">{BOOKING_NOTICE}</p>
          <p className="mt-3 text-muted-foreground">👤 Your first name and the first 2 letters of your last name are visible to other players.</p>
          <h3 className="font-display text-xl uppercase mt-6 mb-3">Your details</h3>
          <form onSubmit={submit} className="grid gap-3">
            <div className="grid sm:grid-cols-2 gap-3">
              <input
                required
                maxLength={60}
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                placeholder="First name"
                className={inputCls}
              />
              <input
                required
                maxLength={60}
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                placeholder="Last name"
                className={inputCls}
              />
            </div>
            <input
              required
              type="email"
              maxLength={120}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Email address"
              className={inputCls}
            />
            <input
              required
              type="tel"
              maxLength={30}
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="Phone number"
              className={inputCls}
            />

            <PhotoPicker value={photo} onChange={setPhoto} />

            <fieldset className="mt-1">
              <legend className="text-sm font-semibold mb-2">Your tennis level</legend>
              <div className="grid gap-2">
                {([
                  { key: "total_beginner", label: "Total beginner", hint: "less than 10 hours of tennis in my life" },
                  { key: "beginner", label: "Beginner", hint: "I know the basics and can rally a bit" },
                  { key: "intermediate", label: "Intermediate", hint: "more than 6 months of tennis with training" },
                  { key: "advanced", label: "Advanced", hint: "years of experience, match play" },
                ] as { key: Level; label: string; hint: string }[]).map((lv) => (
                  <Button
                    type="button"
                    key={lv.key}
                    onClick={() => setLevel(lv.key)}
                    className={`w-full px-4 py-3 rounded-2xl border-2 text-left transition ${
                      level === lv.key
                        ? `${LEVEL_STYLE[lv.key]} ring-2 ring-ink ring-offset-2`
                        : LEVEL_STYLE[lv.key]
                    }`}
                  >
                    <div className="font-semibold break-words">{lv.label}</div>
                    <div className={`text-xs ${level === lv.key ? "opacity-90" : "opacity-90"}`}>
                      {lv.hint}
                    </div>
                  </Button>
                ))}
              </div>
            </fieldset>

            {(() => {
              const existing = myBookings.find(
                (b) => new Date(b.starts_at).getTime() === selectedSlot.start.getTime(),
              );
              if (!existing) return null;
              return (
                <Button
                  type="button"
                  disabled={cancellingId === existing.id}
                  onClick={() => cancelOne(existing.id)}
                  className="mt-3 px-7 py-5 rounded-2xl bg-destructive text-destructive-foreground font-semibold text-lg hover:opacity-90 transition disabled:opacity-50"
                >
                  {cancellingId === existing.id
                    ? "Cancelling…"
                    : existing.cancellable
                      ? "Cancel my booking ❌"
                      : "Cancel — payment due"}
                </Button>
              );
            })()}

            <p className="mt-3 text-xs text-muted-foreground">⏰ Free cancellation up to 48 hours before. After that, the full price is due (also for Urban Sports Club and Wellhub members, without the platform discount).</p>
            <Button
              type="submit"
              disabled={submitting}
              className="mt-2 px-7 py-5 rounded-2xl bg-violet text-violet-foreground font-semibold text-lg hover:opacity-90 transition disabled:opacity-50"
            >
              {submitting ? "Booking…" : "Confirmation 🎾"}
            </Button>


          </form>
        </Modal>
      )}

      {/* AFTER-BOOKING CONFIRMATION — the recap the student reads right after booking. */}
      {confirmation && (
        <Modal onClose={() => setConfirmation(null)}>
          <div className="text-xs font-bold uppercase tracking-widest text-violet mb-2">
            {confirmation.confirmed ? "Session confirmed" : "Spot saved"}
          </div>
          <h3 className="font-display text-xl sm:text-3xl uppercase leading-tight pr-10 break-words">
            {confirmation.confirmed ? "🎾 You're in!" : "⏳ You're booked"}
          </h3>
          <p className="mt-2 text-sm text-muted-foreground break-words">
            {confirmation.confirmed ? (
              <WithIcons text="Your session is confirmed — up to 4 players can join. A confirmation email is on its way." />
            ) : (
              <WithIcons
                text={`Your spot is saved (${confirmation.count}/${confirmation.min} students). The session is confirmed automatically as soon as ${confirmation.min} students of your level join — you'll get an email.`}
              />
            )}

          </p>

          <div className="mt-3 rounded-2xl bg-muted border-2 border-ink/10 p-3.5 sm:p-4">
            <div className="font-display text-sm uppercase mb-3">Session recap</div>
            <dl className="grid gap-1.5 sm:gap-2 text-sm">
              <ConfirmRow label="Date" value={fmtLongDay(confirmation.start)} />
              <ConfirmRow
                label="Time"
                value={`${fmtTime(confirmation.start)}–${fmtTime(
                  new Date(confirmation.start.getTime() + confirmation.duration * 60000),
                )}`}
              />
              <ConfirmRow label="Duration" value={`${confirmation.duration} minutes`} />
              <ConfirmRow
                label="Club"
                value={`${VENUE_LABEL[confirmation.venue]}${confirmation.indoor ? " · INDOOR" : ""}`}
              />
              <ConfirmRow label="Level" value={LEVEL_LABEL[confirmation.level]} />
              <ConfirmRow label="Students" value={`${confirmation.count}/${MAX_PER_SLOT}`} />
            </dl>
          </div>

          {!confirmation.camp && (
            <div className="mt-3 rounded-2xl border-2 border-ink/10 p-3.5 sm:p-4">
              <div className="font-display text-sm uppercase mb-2">How you pay</div>
              <div className="flex justify-between gap-3 text-sm">
                <span className="text-ink/70">Price per person</span>
                <span className="font-display shrink-0">
                  €{(confirmation.priceFromCents / 100).toFixed(0)}–€
                  {(confirmation.priceToCents / 100).toFixed(0)}
                </span>
              </div>
              <p className="mt-2 text-sm break-words">
                {confirmation.paidFromCredits
                  ? "The exact price is taken from your credits when your group is confirmed."
                  : "No pack needed: you pay after the session. Nothing is taken from your account now."}
              </p>
            </div>
          )}

          <div className="mt-3 rounded-2xl bg-destructive/10 border-2 border-destructive p-3.5 sm:p-4">
            <div className="font-display text-base uppercase leading-tight text-destructive">
              Cancellation up to 48h before
            </div>
            <p className="mt-1 text-sm break-words">
              This session appears under “My bookings”, where you can cancel it in time.
            </p>
          </div>

          <div className="mt-4 grid sm:grid-cols-2 gap-2">
            <Button
              type="button"
              onClick={() => {
                setConfirmation(null);
                window.setTimeout(
                  () =>
                    document
                      .getElementById("my-bookings")
                      ?.scrollIntoView({ behavior: "smooth", block: "start" }),
                  60,
                );
              }}
              className="px-4 py-3 sm:py-3.5 rounded-2xl bg-violet text-violet-foreground font-semibold hover:opacity-90 transition"
            >
              See my bookings
            </Button>
            <a
              href={whatsappLink}
              onClick={handleWhatsAppClick}
              target="_blank"
              rel="noopener"
              className="px-4 py-3 sm:py-3.5 text-center rounded-2xl border-2 border-ink/15 font-semibold hover:bg-muted transition"
            >
              <WhatsAppIcon /> Ask a question
            </a>
          </div>
        </Modal>
      )}

      {cancelId && (
        <Modal onClose={() => setCancelId(null)}>
          <h3 className="font-display text-2xl uppercase leading-tight">Confirm cancellation</h3>
          <p className="mt-2 text-sm text-muted-foreground">
            For your security, enter your account password. Cancellation is free at least 48 hours before the session. Within 48 hours, payment remains due unless another player takes your place.
          </p>
          <label className="mt-4 block text-sm font-semibold">Your password</label>
          <input
            type={cancelShowPassword ? "text" : "password"}
            value={cancelPassword}
            autoComplete="current-password"
            onChange={(e) => setCancelPassword(e.target.value)}
            className="mt-1 w-full px-4 py-3.5 rounded-2xl border-2 border-ink/10 bg-background"
          />
          <label className="mt-2 flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={cancelShowPassword}
              onChange={(e) => setCancelShowPassword(e.target.checked)}
            />
            Show password
          </label>
          <Button
            type="button"
            disabled={cancellingId === cancelId}
            onClick={confirmCancel}
            className="mt-5 w-full px-7 py-4 rounded-2xl bg-destructive text-destructive-foreground font-semibold text-lg hover:opacity-90 transition disabled:opacity-50"
          >
            {cancellingId === cancelId ? "Cancelling…" : "Cancel my booking ❌"}
          </Button>
          <Button
            type="button"
            onClick={() => setCancelId(null)}
            className="mt-3 w-full px-7 py-3.5 rounded-2xl border-2 border-ink/15 font-semibold hover:bg-muted transition"
          >
            Keep my booking
          </Button>
        </Modal>
      )}
    </main>
  );
}
