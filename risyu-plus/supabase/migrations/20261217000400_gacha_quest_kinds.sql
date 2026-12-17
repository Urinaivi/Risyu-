-- ガチャ⑨：クエストの条件を増やす（アバターをなでる／ほしいもの登録／お着替え／コーデ作成／交換／未支払いを払う）
alter table public.gacha_quest_defs drop constraint gacha_quest_defs_kind_check;
alter table public.gacha_quest_defs add constraint gacha_quest_defs_kind_check
  check (kind in ('points', 'draw', 'write', 'money', 'stroke', 'wish', 'dress', 'outfit', 'exchange', 'unpaid'));
alter table public.gacha_quest_days drop constraint gacha_quest_days_kind_check;
alter table public.gacha_quest_days add constraint gacha_quest_days_kind_check
  check (kind in ('points', 'draw', 'write', 'money', 'stroke', 'wish', 'dress', 'outfit', 'exchange', 'unpaid'));

-- アバターをなでた回数（1日ごと・本人の分）
create table public.gacha_stroke_days (
  user_id uuid    not null references public.users (id),
  day     date    not null,
  strokes integer not null default 0 check (strokes between 0 and 100000),
  primary key (user_id, day)
);
alter table public.gacha_stroke_days enable row level security;

-- すでにクエストの一覧を使い始めている場合だけ、新しい条件を一覧に足す（空のDBに戻すときは何も入れない）
insert into public.gacha_quest_defs (id, label, kind, sort_order)
select v.id, v.label, v.kind, v.sort_order
  from (values
    ('stroke',   '自分のアバターをなでる',      'stroke',   4),
    ('wish',     'ほしいものを1個登録する',     'wish',     5),
    ('dress',    'お着替えする',                'dress',    6),
    ('outfit',   'コーデを1個新しく作る',       'outfit',   7),
    ('exchange', '1回交換する',                 'exchange', 8),
    ('unpaid',   '未支払いを払う',              'unpaid',   9)
  ) as v(id, label, kind, sort_order)
 where exists (select 1 from public.gacha_settings where quests_seeded)
on conflict (id) do nothing;
