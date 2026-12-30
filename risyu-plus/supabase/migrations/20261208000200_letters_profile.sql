-- お便りとマイページ（段階6）
-- letters：エラー報告・機能要望・その他。管理者が見る。削除はせず「非表示」で残す。
-- users.avatar：プロフィール画像（縮小したJPEGを100KB以下でDBに保存）
-- user_settings：表示設定（テーマ）

alter table public.users
  add column avatar text
  constraint users_avatar_check check (
    avatar is null
    or (avatar ~ '^data:image/jpeg;base64,[A-Za-z0-9+/]+=*$' and char_length(avatar) <= 136600)
  );

create table public.user_settings (
  user_id    uuid primary key references public.users (id),
  theme      text not null default 'light' check (theme in ('light', 'dark')),
  updated_at timestamptz not null default now()
);
create trigger user_settings_set_updated_at before update on public.user_settings
  for each row execute function public.set_updated_at();

create table public.letters (
  id                 uuid primary key default gen_random_uuid(),
  sender_id          uuid not null references public.users (id),
  type               text not null check (type in ('error', 'request', 'other')),
  title              text not null check (char_length(btrim(title)) between 1 and 50),
  body               text not null check (char_length(btrim(body)) between 1 and 1000),
  created_at         timestamptz not null default now(),
  read_at            timestamptz,
  resolved_at        timestamptz,
  resolved_by        uuid references public.users (id),
  resolution_seen_at timestamptz,
  hidden_at          timestamptz,
  constraint letters_resolved_pair check ((resolved_at is null) = (resolved_by is null)),
  constraint letters_seen_needs_resolved check (resolution_seen_at is null or resolved_at is not null)
);
create index letters_sender_idx on public.letters (sender_id, created_at desc);
create index letters_created_idx on public.letters (created_at desc);

-- 送った内容（種類・題名・本文・送信者・日時）は変更できない。削除もできない。
create function public.letters_guard() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'letters cannot be deleted' using errcode = '23000';
  end if;
  if new.sender_id is distinct from old.sender_id or new.type is distinct from old.type
     or new.title is distinct from old.title or new.body is distinct from old.body
     or new.created_at is distinct from old.created_at then
    raise exception 'letter content is immutable' using errcode = '23000';
  end if;
  return new;
end $$;
create trigger letters_guard_update before update on public.letters
  for each row execute function public.letters_guard();
create trigger letters_guard_delete before delete on public.letters
  for each row execute function public.letters_guard();

alter table public.user_settings enable row level security;
alter table public.letters       enable row level security;
