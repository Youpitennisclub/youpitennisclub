CREATE OR REPLACE FUNCTION public.booking_group_key(l public.tennis_level)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT l::text;
$$;

CREATE OR REPLACE FUNCTION public.enforce_booking_capacity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE n integer;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.starts_at::text || NEW.venue, 0));
  IF NEW.starts_at < now() + interval '3 hours' THEN
    RAISE EXCEPTION 'BOOKING_CLOSED';
  END IF;

  SELECT count(*) INTO n
  FROM public.bookings
  WHERE starts_at = NEW.starts_at
    AND venue = NEW.venue
    AND level = NEW.level
    AND cancelled_at IS NULL;

  IF n >= 4 THEN
    RAISE EXCEPTION 'This slot is fully booked';
  END IF;
  IF n = 0 AND NEW.starts_at <= now() + interval '24 hours' THEN
    RAISE EXCEPTION 'LONE_TOO_LATE';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.bookings
    WHERE starts_at = NEW.starts_at
      AND venue = NEW.venue
      AND cancelled_at IS NULL
      AND user_id = NEW.user_id
  ) THEN
    RAISE EXCEPTION 'ALREADY_BOOKED';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_booking_v2(p jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE b public.bookings; old public.bookings; n integer;
BEGIN
  INSERT INTO public.bookings(starts_at,level,venue,first_name,last_name,email,phone,photo_url,user_id,non_member,duration,price_two,price_three,price_four)
  VALUES((p->>'starts_at')::timestamptz,(p->>'level')::public.tennis_level,p->>'venue',p->>'first_name',p->>'last_name',p->>'email',p->>'phone',p->>'photo_url',(p->>'user_id')::uuid,(p->>'non_member')::boolean,(p->>'duration')::integer,(p->>'price_two')::integer,(p->>'price_three')::integer,(p->>'price_four')::integer)
  RETURNING * INTO b;

  SELECT * INTO old
  FROM public.bookings
  WHERE starts_at=b.starts_at
    AND venue=b.venue
    AND cancelled_at IS NOT NULL
    AND payment_due
    AND NOT replacement_resolved
    AND level=b.level
  ORDER BY cancelled_at
  LIMIT 1
  FOR UPDATE;

  IF FOUND THEN
    IF old.user_id IS NOT NULL AND old.charged_cents>0 THEN
      PERFORM public.apply_credit(old.user_id,old.charged_cents,'Refund — replacement joined',old.id);
    END IF;
    UPDATE public.bookings
    SET payment_due=false,replacement_resolved=true,charged_cents=0
    WHERE id=old.id;
    PERFORM public.booking_email(old,'replacement',0);
  END IF;

  PERFORM public.reconcile_booking_slot(b.starts_at,b.venue);
  SELECT * INTO b FROM public.bookings WHERE id=b.id;
  SELECT count(*) INTO n
  FROM public.bookings
  WHERE starts_at=b.starts_at AND venue=b.venue AND level=b.level AND cancelled_at IS NULL;

  IF b.confirmed_at IS NULL THEN
    PERFORM public.booking_email(b,'waiting',n);
  END IF;

  INSERT INTO public.booking_notifications(recipient,subject,body)
  VALUES(
    'youpitennisclub@gmail.com',
    'NEW BOOKING 🎾 — ' || b.first_name || ' ' || b.last_name,
    'NEW BOOKING 🎾' || E'\n\n'
    || '👤 Player: ' || b.first_name || ' ' || b.last_name || E'\n\n'
    || '📅 Date: ' || to_char(b.starts_at AT TIME ZONE 'Europe/Berlin','FMDay DD FMMonth YYYY') || E'\n\n'
    || '🕐 Time: ' || to_char(b.starts_at AT TIME ZONE 'Europe/Berlin','HH24:MI') || ' (Berlin time)' || E'\n\n'
    || '📍 Location: ' || CASE b.venue WHEN 'alemannia' THEN 'BFC Alemannia' ELSE 'TC Longline' END || E'\n\n'
    || '👥 Players: ' || n || '/4' || E'\n\n'
    || '📧 Email: ' || b.email || E'\n\n'
    || '📱 Phone: ' || b.phone
  );

  RETURN jsonb_build_object('ok',true,'id',b.id,'confirmed',b.confirmed_at IS NOT NULL,'count',n,'paidFromCredits',b.charged_cents>0);
END;
$$;

CREATE OR REPLACE FUNCTION public.expire_lone_bookings()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE s record; b public.bookings;
BEGIN
  FOR s IN
    SELECT starts_at,venue,level
    FROM public.bookings
    WHERE cancelled_at IS NULL
      AND starts_at<=now()+interval '24 hours'
      AND starts_at>now()
    GROUP BY starts_at,venue,level
    HAVING count(*)=1
  LOOP
    PERFORM pg_advisory_xact_lock(hashtextextended(s.starts_at::text || s.venue,0));
    IF (
      SELECT count(*) FROM public.bookings
      WHERE starts_at=s.starts_at AND venue=s.venue AND level=s.level AND cancelled_at IS NULL
    )<>1 THEN
      CONTINUE;
    END IF;

    SELECT * INTO b
    FROM public.bookings
    WHERE starts_at=s.starts_at AND venue=s.venue AND level=s.level AND cancelled_at IS NULL
    FOR UPDATE;

    IF b.charged_cents>0 AND b.user_id IS NOT NULL THEN
      PERFORM public.apply_credit(b.user_id,b.charged_cents,'Refund — session underfilled at 24 hours',b.id);
    END IF;
    UPDATE public.bookings
    SET cancelled_at=now(),charged_cents=0,payment_due=false
    WHERE id=b.id;
    PERFORM public.booking_email(b,'expired',1);
    INSERT INTO public.booking_notifications(recipient,subject,body)
    VALUES('youpitennisclub@gmail.com','SESSION CANCELLED — not enough players',b.starts_at::text || ' · ' || b.venue || ' · ' || b.first_name || ' ' || b.last_name);
  END LOOP;

  PERFORM public.retry_booking_notifications();
  IF NOT EXISTS(SELECT 1 FROM public.bookings WHERE cancelled_at IS NULL AND starts_at>now())
    AND NOT EXISTS(SELECT 1 FROM public.booking_notifications WHERE sent_at IS NULL) THEN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname='booking-lifecycle';
  END IF;
END;
$$;