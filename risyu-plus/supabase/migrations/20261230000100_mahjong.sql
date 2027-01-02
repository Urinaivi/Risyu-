-- ミニゲーム「ふたり麻雀」：ふたりがそれぞれのスマホで対戦する。盤面（山・手牌）はサーバーだけが持つ
create table public.mahjong_games (
  id          uuid primary key default gen_random_uuid(),
  day         date not null,                                   -- はじまった日（日本時間）
  host_id     uuid not null references public.users (id),      -- 席0（さいしょに待っていた人）
  guest_id    uuid references public.users (id),               -- 席1
  status      text not null default 'waiting' check (status in ('waiting', 'playing', 'done', 'cancelled')),
  state       jsonb,                                           -- 盤面（山・手牌をふくむ。画面にはそのまま出さない）
  version     integer not null default 0,                      -- 1回操作するごとに +1（同時操作の防止）
  winner_id   uuid references public.users (id),
  tickets     jsonb not null default '{}'::jsonb,              -- 終了時に渡したチケット { ユーザーID: 枚数 }
  closed_by   uuid[] not null default '{}',                    -- 結果画面を閉じた人
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  finished_at timestamptz,
  check (guest_id is null or guest_id <> host_id),
  check (status <> 'playing' or (guest_id is not null and state is not null))
);
create index mahjong_games_day on public.mahjong_games (day);
create index mahjong_games_active on public.mahjong_games (status);
alter table public.mahjong_games enable row level security;
