-- 通知（iPhoneのプッシュ通知）と、お便りの編集（履歴つき）

-- ---------- お便りの編集 ----------
-- 解決前のお便りだけ、送った人が 種類・題名・本文 を直せる。直す前の内容は letter_edits に残る。
-- 送信者・送信日時は変えられない。削除もできない。解決済みのお便りは変えられない。
alter table public.letters add column edited_at timestamptz;

create table public.letter_edits (
  id         uuid primary key default gen_random_uuid(),
  letter_id  uuid not null references public.letters (id),
  old_type   text not null check (old_type in ('error', 'request', 'other')),
  old_title  text not null,
  old_body   text not null,
  edited_at  timestamptz not null default now()
);
create index letter_edits_letter_idx on public.letter_edits (letter_id, edited_at);

create function public.letter_edits_guard() returns trigger
language plpgsql set search_path = ''
as $$
begin
  raise exception 'letter edit history is append-only' using errcode = '23000';
end $$;
create trigger letter_edits_guard_update before update on public.letter_edits
  for each row execute function public.letter_edits_guard();
create trigger letter_edits_guard_delete before delete on public.letter_edits
  for each row execute function public.letter_edits_guard();

create or replace function public.letters_guard() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'letters cannot be deleted' using errcode = '23000';
  end if;
  if new.sender_id is distinct from old.sender_id or new.created_at is distinct from old.created_at then
    raise exception 'letter content is immutable' using errcode = '23000';
  end if;
  if new.type is distinct from old.type or new.title is distinct from old.title or new.body is distinct from old.body then
    if old.resolved_at is not null or new.resolved_at is not null then
      raise exception 'letter content is immutable' using errcode = '23000';
    end if;
    insert into public.letter_edits (letter_id, old_type, old_title, old_body)
      values (old.id, old.type, old.title, old.body);
    new.edited_at := now();
  end if;
  return new;
end $$;

-- ---------- 通知の設定 ----------
alter table public.user_settings
  add column notify_letters boolean not null default true,
  add column notify_money   boolean not null default true,
  add column notify_login   boolean not null default true,
  add column login_notified_at timestamptz;

-- ---------- プッシュ通知の鍵と、届け先 ----------
-- 鍵（VAPID）はアプリが最初に使うときに自動で作る。秘密鍵は APP_SECRET から作った鍵で暗号化して入れる。
create table public.push_config (
  id              boolean primary key default true check (id),
  public_key      text not null,
  private_key_enc text not null,
  created_at      timestamptz not null default now()
);

create table public.push_subscriptions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.users (id),
  endpoint   text not null check (endpoint ~ '^https://' and char_length(endpoint) <= 2048),
  p256dh     text not null check (char_length(p256dh) between 1 and 200),
  auth       text not null check (char_length(auth) between 1 and 100),
  created_at timestamptz not null default now(),
  constraint push_subscriptions_endpoint_unique unique (endpoint)
);
create index push_subscriptions_user_idx on public.push_subscriptions (user_id);

alter table public.letter_edits       enable row level security;
alter table public.push_config        enable row level security;
alter table public.push_subscriptions enable row level security;
