-- ガチャ⑦：着せ替えの途中の下書き（保存前に画面を閉じても、続きから再開できる）。本人の分だけ、1人1件
create table public.gacha_dress_drafts (
  user_id    uuid primary key references public.users (id),
  items      jsonb not null check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) <= 40),
  base       jsonb not null check (jsonb_typeof(base) = 'array' and jsonb_array_length(base) <= 40),   -- 下書きを作ったときの、保存済みの装備
  updated_at timestamptz not null default now()
);
alter table public.gacha_dress_drafts enable row level security;
