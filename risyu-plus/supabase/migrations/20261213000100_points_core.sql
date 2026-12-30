-- 我らのポイカツ（その1）：週間目標・日ごとのクリア・ポイント履歴
-- ポイントの残高は、points_ledger（履歴）の合計だけで決まる。残高を直接書き換える場所は無く、
-- 履歴は追加するだけで、あとから書き換えたり消したりできない。

-- ---------- 週間目標 ----------
-- 週は月曜はじまり。1人1週に1件。一度決めたら変更も削除もできない。
create table public.points_weekly_goals (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.users (id),
  week_start  date not null check (extract(isodow from week_start) = 1),
  daily_limit  integer check (daily_limit between 1 and 10000000),
  weekly_limit integer check (weekly_limit between 1 and 100000000),
  created_at  timestamptz not null default now(),
  constraint points_goal_one_per_week unique (user_id, week_start),
  constraint points_goal_has_limit check (daily_limit is not null or weekly_limit is not null)
);

create function public.points_immutable() returns trigger
language plpgsql set search_path = ''
as $$
begin
  raise exception '% rows cannot be changed or deleted', tg_table_name using errcode = '23000';
end $$;

create trigger points_weekly_goals_immutable before update or delete on public.points_weekly_goals
  for each row execute function public.points_immutable();

-- ---------- 日ごとのクリア ----------
-- 1人1日に1件（cleared が true=クリア済み／false=取り消し）
create table public.points_daily_clears (
  user_id    uuid not null references public.users (id),
  day        date not null check (day >= date '2000-01-01'),
  cleared    boolean not null,
  updated_by uuid not null references public.users (id),
  updated_at timestamptz not null default now(),
  primary key (user_id, day)
);

-- ---------- ポイント履歴 ----------
create table public.points_ledger (
  id            uuid primary key default gen_random_uuid(),
  seq           bigserial unique,
  user_id       uuid not null references public.users (id),
  kind          text not null check (kind in ('earn', 'adjust', 'spend', 'refund')),
  amount        integer not null check (amount <> 0),
  balance_after integer not null,
  for_date      date,
  note          text not null check (char_length(note) between 1 and 200),
  created_by    uuid not null references public.users (id),
  created_at    timestamptz not null default now(),
  -- クリア由来の獲得・修正には、必ず対象の日付がある
  constraint points_ledger_date_for_clear check ((kind in ('earn', 'adjust')) = (for_date is not null) or kind in ('spend', 'refund'))
);
create index points_ledger_user_idx on public.points_ledger (user_id, seq desc);
-- 同じ日のクリアで「獲得」が2回入ることを、DBが止める（二重付与の防止）
create unique index points_ledger_one_earn_per_day on public.points_ledger (user_id, for_date) where kind = 'earn';

create trigger points_ledger_immutable before update or delete on public.points_ledger
  for each row execute function public.points_immutable();

alter table public.points_weekly_goals enable row level security;
alter table public.points_daily_clears enable row level security;
alter table public.points_ledger       enable row level security;
