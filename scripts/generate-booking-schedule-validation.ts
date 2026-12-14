import { writeFileSync } from 'node:fs';
import { buildSlotsForDate, calendarDay, fmtTime } from '../src/lib/calendar-schedule';

// Compile the shared official season schedule for the database's insert safeguard.
// Re-run when the official schedule changes, and apply the output as a migration.
const schedule: Record<string, Record<string, [string, number][]>> = {};
for (const day = calendarDay('2026-10-07'); day <= calendarDay('2027-04-04'); day.setUTCDate(day.getUTCDate() + 1)) {
  const date = day.toISOString().slice(0, 10);
  for (const slot of buildSlotsForDate(day)) {
    ((schedule[date] ??= {})[slot.venue] ??= []).push([fmtTime(slot.start), slot.duration]);
  }
}
const sql = `CREATE OR REPLACE FUNCTION public.is_official_booking_slot(t timestamptz, v text, d integer)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = public AS $fn$
  SELECT t = date_trunc('minute', t) AND COALESCE(
    ($schedule$${JSON.stringify(schedule)}$schedule$::jsonb -> to_char(t AT TIME ZONE 'Europe/Berlin','YYYY-MM-DD') -> v)
      @> jsonb_build_array(jsonb_build_array(to_char(t AT TIME ZONE 'Europe/Berlin','HH24:MI'),d)), false
  );
$fn$;
REVOKE ALL ON FUNCTION public.is_official_booking_slot(timestamptz,text,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_official_booking_slot(timestamptz,text,integer) TO service_role;

CREATE OR REPLACE FUNCTION public.enforce_booking_capacity()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE n integer;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.starts_at::text || NEW.venue,0));
  IF NOT public.is_official_booking_slot(NEW.starts_at,NEW.venue,NEW.duration) THEN
    RAISE EXCEPTION 'INVALID_SLOT: This time is not in the official Berlin schedule for this club.';
  END IF;
  SELECT count(*) INTO n FROM public.bookings
  WHERE starts_at=NEW.starts_at AND venue=NEW.venue AND level=NEW.level AND cancelled_at IS NULL;
  IF n>=4 THEN RAISE EXCEPTION 'This slot is fully booked'; END IF;
  IF EXISTS(SELECT 1 FROM public.bookings WHERE starts_at=NEW.starts_at AND venue=NEW.venue AND cancelled_at IS NULL AND user_id=NEW.user_id) THEN
    RAISE EXCEPTION 'ALREADY_BOOKED';
  END IF;
  -- Only privileged maintenance can set this transaction-local flag. Browser writes are revoked.
  -- It bypasses deadlines for past records only, never schedule, capacity or duplicate checks.
  IF NEW.starts_at < now() AND current_setting('youpi.historical_correction',true)='approved-2026-12-13' THEN RETURN NEW; END IF;
  IF NEW.starts_at<now()+interval '3 hours' THEN RAISE EXCEPTION 'BOOKING_CLOSED'; END IF;
  IF n=0 AND NEW.starts_at<=now()+interval '24 hours' THEN RAISE EXCEPTION 'LONE_TOO_LATE'; END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.enforce_booking_capacity() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.wake_booking_lifecycle()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $fn$
DECLARE cfg public.booking_delivery_config;
BEGIN
  IF TG_TABLE_NAME='bookings' AND current_setting('youpi.historical_correction',true)='approved-2026-12-13' THEN RETURN NEW; END IF;
  IF NOT EXISTS(SELECT 1 FROM cron.job WHERE jobname='booking-lifecycle') THEN
    PERFORM cron.schedule('booking-lifecycle','0 * * * *','SELECT public.expire_lone_bookings()');
  END IF;
  IF TG_TABLE_NAME='booking_notifications' THEN
    SELECT * INTO cfg FROM public.booking_delivery_config WHERE id;
    IF FOUND THEN PERFORM net.http_post(url:=cfg.callback_url,headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||cfg.secret),body:='{}'::jsonb); END IF;
  END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.wake_booking_lifecycle() FROM PUBLIC, anon, authenticated;
`;
writeFileSync(process.argv[2] ?? '/tmp/booking-schedule-validation.sql', sql);
console.log('Compiled',Object.keys(schedule).length,'official calendar days');
