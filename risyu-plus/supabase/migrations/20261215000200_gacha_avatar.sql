-- ガチャ（その2）：アバター・着せ替え・コーデ・ガチャアルバム・パーツ交換・SECRET通知
create table public.gacha_avatars (
  user_id    uuid primary key references public.users (id),
  name       text check (name is null or char_length(btrim(name)) between 1 and 12),   -- アバターの名前（ニックネームとは別）
  equipment  jsonb not null check (jsonb_typeof(equipment) = 'object'),
  updated_at timestamptz not null default now()
);

create table public.gacha_outfits (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.users (id),
  name       text not null check (char_length(btrim(name)) between 1 and 20),
  equipment  jsonb not null check (jsonb_typeof(equipment) = 'object'),
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);
create index gacha_outfits_user_idx on public.gacha_outfits (user_id, sort_order, created_at);
-- お気に入りコーデは1人10種類まで（DBでも止める）
create function public.gacha_outfits_limit() returns trigger language plpgsql set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('gacha-outfits:' || new.user_id::text, 0));
  if (select count(*) from public.gacha_outfits where user_id = new.user_id) >= 10 then
    raise exception 'outfit limit' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger gacha_outfits_limit before insert on public.gacha_outfits for each row execute function public.gacha_outfits_limit();

-- ガチャアルバム：結果画像（アプリ内で生成したもの）。本人だけが見られる（APIで本人確認）
create table public.gacha_albums (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.users (id),
  mime       text not null check (mime in ('image/jpeg', 'image/png')),
  data       text not null check (char_length(data) between 100 and 600000),   -- base64
  meta       jsonb not null,
  created_at timestamptz not null default now()
);
create index gacha_albums_user_idx on public.gacha_albums (user_id, created_at desc);

-- パーツ交換：申請者が give_part を渡し、相手の want_part をもらう。相手が承認したときに成立
create table public.gacha_exchanges (
  id          uuid primary key default gen_random_uuid(),
  from_user   uuid not null references public.users (id),
  to_user     uuid not null references public.users (id),
  give_part   text not null references public.gacha_parts (id),
  want_part   text not null references public.gacha_parts (id),
  status      text not null default 'pending' check (status in ('pending', 'completed', 'declined', 'cancelled')),
  created_at  timestamptz not null default now(),
  resolved_at timestamptz,
  constraint gacha_exchanges_two_people check (from_user <> to_user),
  constraint gacha_exchanges_two_parts check (give_part <> want_part),
  constraint gacha_exchanges_resolved check ((status = 'pending') = (resolved_at is null))
);
create index gacha_exchanges_pending_idx on public.gacha_exchanges (to_user, status);
create index gacha_exchanges_from_idx on public.gacha_exchanges (from_user, status);

-- SECRETを引いたことを、二人のホームに知らせる
create table public.gacha_secret_notices (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.users (id),
  part_id    text not null references public.gacha_parts (id),
  created_at timestamptz not null default now()
);
create index gacha_secret_notices_idx on public.gacha_secret_notices (created_at desc);

alter table public.gacha_avatars enable row level security;
alter table public.gacha_outfits enable row level security;
alter table public.gacha_albums enable row level security;
alter table public.gacha_exchanges enable row level security;
alter table public.gacha_secret_notices enable row level security;
