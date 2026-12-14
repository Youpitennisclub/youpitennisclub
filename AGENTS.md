# Architecture

- Date-scoped calendar exclusions live in a browser-safe availability helper with unit tests so one-off coach changes do not alter other schedules.
- Official slots and Berlin wall-clock conversion live in `src/lib/calendar-schedule.ts`, shared by the calendar and server validation; navigation uses UTC day markers and query boundaries use Berlin midnight to avoid device-time and DST drift.
- Group capacity, confirmation, repricing and expiry are scoped to exact level plus venue/time in database RPCs; independent levels must not count toward or block one another.

- Render nationality flags as CDN-backed image assets rather than emoji or country-code text so Chrome displays them consistently across operating systems.

- Shared public navigation lives in `src/components/SiteHeader.tsx` so desktop and mobile menus stay consistent across content routes.
- Every WhatsApp link keeps its plain `wa.me` anchor (`href`, `target="_blank"`, `rel="noopener"`) plus `handleWhatsAppClick` from `src/components/WhatsAppIcon.tsx`: new tab when allowed, else top-frame navigation, else an explanatory toast — because the preview iframe blocks new tabs and WhatsApp's pages refuse iframes, which made plain anchors silently dead there.
- Site feedback is split: `FeedbackSection` (home page) renders only the intro plus the Google review card and a link; the review form and the published reviews live in `FeedbackBoard` on the `/leave-a-review` route — because the home page must stay short and reviews now have their own menu entry.
- The public header must never produce sideways scrolling on phones: below 520px the language switcher shows only flag + language code (the full language name and the globe appear from 520px up) and the logo link is allowed to shrink and wrap — because switcher + menu button plus a full-size logo overflowed the viewport by up to 43px at 320px.
- The desktop nav is `shrink-0 text-xs gap-4` and the logo text is `xl:whitespace-nowrap`: the header is capped at `max-w-7xl` (1248px of inner width), so with seven menu items any larger nav squeezes the logo into a mid-word wrap or pushes "Contact" under the language selector.
- Student credits live in `student_credits` + `credit_transactions` and change only through the service-role `apply_credit` SQL function (called from server code): one atomic place for balance + history. Prices come from `sessionPriceCents` in `src/lib/prices.ts`; charged on group confirmation, refunded on cancellation.
- Students have no write access to bookings, student_credits or credit_transactions (grants revoked, no write policies); every write goes through server code with the service role, and credit changes only via coach-gated `adminAdjustCredits` → `apply_credit` — so the browser can never bypass the credit check or the fixed pack amount.
- Booking creation/cancellation and group credit repricing use transactional database RPCs with slot advisory locks; server-computed prices are stored per booking to prevent capacity races and price divergence.
- Booking expiry and notification retries share one wake-on-enqueue lifecycle job, stopped when no future bookings or undelivered notifications remain; signed callback delivery uses idempotent email keys to avoid duplicate messages.
- The booking page scopes its own semantic colors and accessible level/club treatments under `.booking-page`; other pages retain their existing theme.
- Tournament spots live in `tournament_registrations` and are reserved only through the service-role `join_tournament` RPC (advisory lock, 8 per hour) — so capacity cannot be exceeded from the browser.
