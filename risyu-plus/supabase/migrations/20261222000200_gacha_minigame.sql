-- ミニゲーム「ほしキャッチ」：ふたりで点数を競って、ガチャチケットをもらう
create table public.gacha_minigame_plays (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.users (id),
  day         date not null,                       -- 日本時間のその日（同じ日は、ふたりとも同じ並びで遊ぶ）
  started_at  timestamptz not null default now(),
  finished_at timestamptz,
  score       integer check (score between 0 and 1000),
  tickets     integer not null default 0 check (tickets between 0 and 1000),
  check ((finished_at is null) = (score is null))
);
create index gacha_minigame_plays_user_day on public.gacha_minigame_plays (user_id, day);
alter table public.gacha_minigame_plays enable row level security;

-- チケットの履歴に、ミニゲーム用の理由を足す
alter table public.gacha_ledger drop constraint gacha_ledger_reason_check;
alter table public.gacha_ledger add constraint gacha_ledger_reason_check
  check (reason in ('draw_single', 'draw_ten', 'duplicate', 'login', 'login_milestone', 'quest', 'quest_all', 'admin', 'event', 'sale', 'minigame', 'minigame_win'));
