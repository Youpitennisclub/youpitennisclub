CREATE TABLE public.coach_calendar_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  starts_at timestamptz NOT NULL,
  venue text NOT NULL CHECK (venue IN ('alemannia','longline')),
  duration integer NOT NULL CHECK (duration > 0 AND duration <= 240),
  player_label text NOT NULL CHECK (length(trim(player_label)) BETWEEN 1 AND 80),
  level public.tennis_level,
  UNIQUE (starts_at,venue,player_label)
);
GRANT ALL ON public.coach_calendar_entries TO service_role;
REVOKE ALL ON public.coach_calendar_entries FROM anon, authenticated;
ALTER TABLE public.coach_calendar_entries ENABLE ROW LEVEL SECURITY;