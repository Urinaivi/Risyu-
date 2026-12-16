-- ガチャ（デイリークエストを、管理画面で編集できる一覧にする）
-- 一覧から、毎日3個をランダムに選ぶ。選んだものは、その日のぶんを記録して、途中で一覧を直しても今日の内容は変わらない。
create table public.gacha_quest_defs (
  id         text primary key check (id ~ '^[a-z0-9-]{1,40}$'),
  label      text    not null check (char_length(btrim(label)) between 1 and 60),
  kind       text    not null check (kind in ('points', 'draw', 'write', 'money')),   -- アプリが自動で確かめられる条件
  reward     integer check (reward is null or reward between 0 and 100000),            -- 空なら、ボーナス設定の「1つ達成ごと」を使う
  enabled    boolean not null default true,
  sort_order integer not null default 0
);

create table public.gacha_quest_days (
  day        date    not null,
  quest_id   text    not null,
  label      text    not null,
  kind       text    not null check (kind in ('points', 'draw', 'write', 'money')),
  reward     integer not null check (reward between 0 and 100000),
  sort_order integer not null default 0,
  primary key (day, quest_id)
);

-- いままでの固定3種以外のIDも受け取りの記録に使えるようにする
alter table public.gacha_quest_claims drop constraint gacha_quest_claims_quest_check;
alter table public.gacha_quest_claims add constraint gacha_quest_claims_quest_check check (char_length(quest) between 1 and 40);

-- 最初の一覧を入れたかどうか（入れたあとに全部消しても、勝手に戻らない）
alter table public.gacha_settings add column quests_seeded boolean not null default false;

alter table public.gacha_quest_defs enable row level security;
alter table public.gacha_quest_days enable row level security;
