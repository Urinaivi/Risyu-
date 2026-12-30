-- ガチャ（その1）：ガチャチケット・抽選・天井・履歴・所持パーツ・ログインボーナス・デイリークエスト
-- チケットの残高は gacha_wallets、増減の履歴は gacha_ledger（追加するだけで、書き換え・削除はできない）。
-- 抽選・チケット・天井は、すべてサーバー側のトランザクションの中で更新する。ブラウザからDBへ直接は書けない（RLS有効・ポリシー無し）。

create table public.gacha_wallets (
  user_id    uuid primary key references public.users (id),
  tickets    integer not null default 0 check (tickets >= 0),
  pity       integer not null default 0 check (pity between 0 and 99),   -- 全テーマ共通の天井カウント
  updated_at timestamptz not null default now()
);

create table public.gacha_ledger (
  id            uuid primary key default gen_random_uuid(),
  seq           bigserial unique,
  user_id       uuid not null references public.users (id),
  delta         integer not null check (delta <> 0),
  balance_after integer not null check (balance_after >= 0),
  reason        text not null check (reason in ('draw_single', 'draw_ten', 'duplicate', 'login', 'login_milestone', 'quest', 'quest_all', 'admin')),
  ref           text check (char_length(ref) <= 120),   -- 二重付与を止めるための印（例: login:2026-12-15）
  created_at    timestamptz not null default now()
);
create index gacha_ledger_user_idx on public.gacha_ledger (user_id, seq desc);
create unique index gacha_ledger_ref_once on public.gacha_ledger (user_id, ref) where ref is not null;
create trigger gacha_ledger_immutable before update or delete on public.gacha_ledger
  for each row execute function public.points_immutable();

create table public.gacha_themes (
  id         text primary key check (id ~ '^[a-z0-9-]{1,40}$'),
  name       text not null check (char_length(btrim(name)) between 1 and 40),
  description text check (char_length(description) <= 200),
  kind       text not null check (kind in ('event', 'permanent')),
  image_path text check (char_length(image_path) <= 300),
  starts_at  timestamptz not null,
  ends_at    timestamptz check (ends_at is null or ends_at > starts_at),
  sort_order integer not null default 0,
  published  boolean not null default false
);

create table public.gacha_parts (
  id          text primary key check (id ~ '^[a-z0-9-]{1,60}$'),
  theme_id    text not null references public.gacha_themes (id),
  name        text not null check (char_length(btrim(name)) between 1 and 40),
  description text check (char_length(description) <= 200),
  category    text not null check (category in ('back_hair','front_hair','eyes','mouth','cheek','top','bottom','onepiece','shoes','hair_acc','acc')),
  rarity      text not null check (rarity in ('N','R','SR','SSR','SECRET')),
  image_path  text check (char_length(image_path) <= 300),
  layer_order integer not null default 0,
  in_pool     boolean not null default true,
  sort_order  integer not null default 0
);
create index gacha_parts_theme_idx on public.gacha_parts (theme_id, rarity);

create table public.gacha_rates (   -- 通常枠(normal)と10連最終枠(guaranteed)
  slot    text not null check (slot in ('normal', 'guaranteed')),
  rarity  text not null check (rarity in ('N','R','SR','SSR','SECRET')),
  percent numeric(7,4) not null check (percent >= 0 and percent <= 100),
  primary key (slot, rarity)
);

-- ログインボーナス・クエストの設定（1行だけ）。値は管理者が変えられる。
create table public.gacha_settings (
  id             boolean primary key default true check (id),
  login_base     integer not null check (login_base between 0 and 100000),
  login_step     integer not null check (login_step between 0 and 100000),   -- 連続1日ぶん増える量
  login_step_max integer not null check (login_step_max between 0 and 365),  -- 何日目まで増えるか
  milestones     jsonb   not null,                                           -- {"7": 300, ...} 連続日数 → 追加チケット
  quest_reward   integer not null check (quest_reward between 0 and 100000),
  quest_all_bonus integer not null check (quest_all_bonus between 0 and 100000)
);

-- 同じ操作の再送で、二重に消費・付与しないための記録
create table public.gacha_draw_requests (
  user_id    uuid not null references public.users (id),
  request_id uuid not null,
  result     jsonb not null,
  created_at timestamptz not null default now(),
  primary key (user_id, request_id)
);

create table public.gacha_draw_history (   -- 直近100件だけ残す
  id         bigserial primary key,
  user_id    uuid not null references public.users (id),
  theme_id   text not null references public.gacha_themes (id),
  part_id    text not null references public.gacha_parts (id),
  rarity     text not null check (rarity in ('N','R','SR','SSR','SECRET')),
  guarantee  text not null default 'none' check (guarantee in ('none', 'rplus', 'pity')),
  ssr_kind   text check (ssr_kind in ('normal', 'pity')),
  created_at timestamptz not null default now()
);
create index gacha_draw_history_user_idx on public.gacha_draw_history (user_id, id desc);

create table public.gacha_items (
  user_id uuid not null references public.users (id),
  part_id text not null references public.gacha_parts (id),
  count   integer not null default 1 check (count >= 1),
  primary key (user_id, part_id)
);

-- 連続ログイン
create table public.gacha_login (
  user_id   uuid primary key references public.users (id),
  streak    integer not null check (streak >= 1),
  best      integer not null check (best >= 1),
  last_date date not null
);

-- デイリークエストの受け取り（1人・1日・1種類に1回）。quest = 'points' | 'draw' | 'write'
create table public.gacha_quest_claims (
  user_id uuid not null references public.users (id),
  day     date not null,
  quest   text not null check (quest in ('points', 'draw', 'write')),
  primary key (user_id, day, quest)
);

alter table public.gacha_wallets enable row level security;
alter table public.gacha_ledger enable row level security;
alter table public.gacha_themes enable row level security;
alter table public.gacha_parts enable row level security;
alter table public.gacha_rates enable row level security;
alter table public.gacha_settings enable row level security;
alter table public.gacha_draw_requests enable row level security;
alter table public.gacha_draw_history enable row level security;
alter table public.gacha_items enable row level security;
alter table public.gacha_login enable row level security;
alter table public.gacha_quest_claims enable row level security;
