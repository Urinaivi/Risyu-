-- ミニゲーム「バリスタEveryday」：1プレイ＝お客さん1人。1日3回まで
create table public.barista_plays (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.users (id),
  day           date not null,                       -- 日本時間のその日
  started_at    timestamptz not null default now(),
  finished_at   timestamptz,
  customer      text not null,                       -- お客さん（来店回数は、これの数で数える）
  mood          text not null,                       -- その日の気分
  rank_at_start integer not null check (rank_at_start between 1 and 10),
  asked         text[] not null default '{}',        -- した質問（最大3つ）
  drink         jsonb,
  ops           jsonb,
  satisfaction  integer check (satisfaction between 0 and 100),
  grade         text check (grade in ('S', 'A', 'B', 'C', 'D')),
  exp           integer not null default 0 check (exp between 0 and 1000),
  tickets       integer not null default 0 check (tickets between 0 and 10000),
  check (cardinality(asked) <= 3),
  check ((finished_at is null) = (satisfaction is null))
);
create index barista_plays_user_day on public.barista_plays (user_id, day);
alter table public.barista_plays enable row level security;
