-- ガチャ（その4）：ログイン救済（アバターを100回撫でると、途切れた連続ログインを続けたことにする）
-- 救済の回数・期限・達成は、操作した本人の分だけをサーバーで数える。
create table public.gacha_rescue (
  user_id     uuid primary key references public.users (id),
  prev_streak integer not null check (prev_streak >= 1),     -- 途切れる前の連続日数
  break_day   date    not null,                              -- 途切れた日（最初にログインしなかった日）
  strokes     integer not null default 0 check (strokes between 0 and 100),
  day_strokes integer not null default 0 check (day_strokes between 0 and 100),
  stroke_day  date,
  done        boolean not null default false,
  constraint gacha_rescue_done_full check (not done or strokes = 100)
);
alter table public.gacha_rescue enable row level security;
