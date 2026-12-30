-- ガチャ（その3）：管理画面のための保存画像・イベント／記念日／誕生日のプレゼント
create table public.gacha_images (   -- テーマの画像・パーツの絵（透過PNG／JPEG）。base64で保存
  id         uuid primary key default gen_random_uuid(),
  mime       text not null check (mime in ('image/jpeg', 'image/png')),
  data       text not null check (char_length(data) between 100 and 400000),
  created_at timestamptz not null default now()
);

-- イベントのプレゼント（チケットだけ。限定パーツは作らない）
create table public.gacha_events (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(btrim(name)) between 1 and 30),
  on_date     date not null check (on_date between date '2000-01-01' and date '2100-12-31'),
  days        integer not null default 1 check (days between 1 and 31),      -- 何日間受け取れるか
  tickets     integer not null check (tickets between 1 and 1000000),
  recurring   boolean not null default false,                                 -- 毎年くりかえす（記念日・誕生日）
  target_user uuid references public.users (id),                              -- 空なら二人とも。誕生日は本人だけ
  enabled     boolean not null default true,
  created_at  timestamptz not null default now()
);

-- チケット履歴の理由に「event」を追加
alter table public.gacha_ledger drop constraint gacha_ledger_reason_check;
alter table public.gacha_ledger add constraint gacha_ledger_reason_check
  check (reason in ('draw_single', 'draw_ten', 'duplicate', 'login', 'login_milestone', 'quest', 'quest_all', 'admin', 'event'));

alter table public.gacha_images enable row level security;
alter table public.gacha_events enable row level security;
