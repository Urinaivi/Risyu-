-- 旧Stage4のcalendar_memosスキーマをStage5の形へ移行
DO $$
BEGIN
  IF to_regclass('public.calendar_memos') IS NOT NULL THEN
    ALTER TABLE public.calendar_memos ADD COLUMN IF NOT EXISTS memo_date date;
    ALTER TABLE public.calendar_memos ADD COLUMN IF NOT EXISTS body text;
    ALTER TABLE public.calendar_memos ADD COLUMN IF NOT EXISTS version integer;

    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'calendar_memos' AND column_name = 'date'
    ) THEN
      UPDATE public.calendar_memos SET memo_date = coalesce(memo_date, date) WHERE memo_date IS NULL;
    END IF;

    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'calendar_memos' AND column_name = 'text'
    ) THEN
      UPDATE public.calendar_memos SET body = coalesce(body, text, '') WHERE body IS NULL;
    END IF;

    UPDATE public.calendar_memos SET body = '' WHERE body IS NULL;
    UPDATE public.calendar_memos SET version = 1 WHERE version IS NULL;

    ALTER TABLE public.calendar_memos ALTER COLUMN memo_date SET NOT NULL;
    ALTER TABLE public.calendar_memos ALTER COLUMN body SET NOT NULL;
    ALTER TABLE public.calendar_memos ALTER COLUMN body SET DATA TYPE text;
    ALTER TABLE public.calendar_memos ALTER COLUMN version SET DEFAULT 1;
    ALTER TABLE public.calendar_memos ALTER COLUMN version SET NOT NULL;

    DROP TRIGGER IF EXISTS calendar_memos_guard_change ON public.calendar_memos;
    DROP TRIGGER IF EXISTS calendar_memos_set_updated_at ON public.calendar_memos;
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS calendar_memos_date_stage5_idx ON public.calendar_memos (memo_date);
