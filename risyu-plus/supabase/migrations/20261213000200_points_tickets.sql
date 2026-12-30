-- 我らのポイカツ（その2）：ご褒美券・交換・使用申請と承認・ご褒美案・お知らせ

-- 最初に入れる初期データの「入れ済み」目印など（バックアップで戻したあとに、初期データを二重に入れないため）
create table public.points_meta (
  key   text primary key check (char_length(key) between 1 and 50),
  value text not null
);

-- ---------- ご褒美券マスタ（公開中の券） ----------
-- 削除は「消した印」を付けるだけ。交換済みのチケットは、交換時の内容を自分でコピーして持っているので、影響しない。
create table public.points_catalog (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 1 and 30),
  description text not null check (char_length(description) between 1 and 300),
  cost        integer not null check (cost between 1 and 1000000),
  released    boolean not null default true,
  sort_order  integer not null default 0,
  deleted_at  timestamptz,
  created_by  uuid references public.users (id),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- ---------- ご褒美案の申請 ----------
create table public.points_proposals (
  id          uuid primary key default gen_random_uuid(),
  proposer_id uuid not null references public.users (id),
  name        text not null check (char_length(name) between 1 and 30),
  description text not null check (char_length(description) between 1 and 300),
  amount      integer check (amount between 0 and 10000000),
  status      text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  catalog_id  uuid references public.points_catalog (id),
  decided_by  uuid references public.users (id),
  decided_at  timestamptz,
  created_at  timestamptz not null default now(),
  constraint points_proposal_decided check ((status = 'pending') = (decided_at is null))
);
create index points_proposals_status_idx on public.points_proposals (status, created_at);

-- ---------- 交換済みチケット ----------
create table public.points_tickets (
  id           uuid primary key default gen_random_uuid(),
  owner_id     uuid not null references public.users (id),
  request_id   uuid not null,                       -- 画面が付ける番号。同じ交換の二重送信を1回にまとめる
  catalog_id   uuid references public.points_catalog (id),
  name         text not null,                       -- 交換した時点の内容のコピー
  description  text not null,
  cost         integer not null check (cost > 0),
  status       text not null default 'unused' check (status in ('unused', 'requested', 'used', 'cancelled')),
  acquired_at  timestamptz not null default now(),
  used_on      date,                                -- 使った日（承認された使用希望日）
  used_at      timestamptz,                         -- 承認された日時
  cancelled_at timestamptz,
  constraint points_ticket_request_unique unique (owner_id, request_id),
  constraint points_ticket_used_fields check ((status = 'used') = (used_on is not null and used_at is not null)),
  constraint points_ticket_cancel_fields check ((status = 'cancelled') = (cancelled_at is not null))
);
create index points_tickets_owner_idx on public.points_tickets (owner_id, status);

-- 交換時の内容は変えられない。使用済み・取り消し済みのチケットは、状態を戻せない（二重使用・二重返還の防止）
create function public.points_tickets_guard() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'tickets cannot be deleted' using errcode = '23000';
  end if;
  if new.owner_id is distinct from old.owner_id or new.request_id is distinct from old.request_id
     or new.catalog_id is distinct from old.catalog_id or new.name is distinct from old.name
     or new.description is distinct from old.description or new.cost is distinct from old.cost
     or new.acquired_at is distinct from old.acquired_at then
    raise exception 'ticket content is immutable' using errcode = '23000';
  end if;
  if old.status in ('used', 'cancelled') and new.status is distinct from old.status then
    raise exception 'ticket is already finished' using errcode = '23000';
  end if;
  return new;
end $$;
create trigger points_tickets_guard_trg before update or delete on public.points_tickets
  for each row execute function public.points_tickets_guard();

-- ---------- 使用申請 ----------
create table public.points_ticket_requests (
  id           uuid primary key default gen_random_uuid(),
  ticket_id    uuid not null references public.points_tickets (id),
  requested_by uuid not null references public.users (id),
  desired_on   date not null,
  status       text not null default 'pending' check (status in ('pending', 'approved', 'withdrawn')),
  requested_at timestamptz not null default now(),
  decided_by   uuid references public.users (id),
  decided_at   timestamptz,
  constraint points_request_decided check ((status = 'approved') = (decided_by is not null and decided_at is not null)),
  constraint points_request_not_self check (decided_by is null or decided_by <> requested_by)  -- 自分の申請は自分で承認できない
);
-- 1枚のチケットに、承認待ちの申請は同時に1つまで
create unique index points_request_one_pending on public.points_ticket_requests (ticket_id) where status = 'pending';
create unique index points_request_one_approved on public.points_ticket_requests (ticket_id) where status = 'approved';

-- ---------- ホームに出すお知らせ ----------
create table public.points_notices (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.users (id),
  kind        text not null check (kind in ('approved', 'proposal_sent')),
  ticket_id   uuid references public.points_tickets (id),
  proposal_id uuid references public.points_proposals (id),
  message     text not null check (char_length(message) between 1 and 200),
  created_at  timestamptz not null default now(),
  read_at     timestamptz
);
create index points_notices_user_idx on public.points_notices (user_id, read_at, created_at desc);

-- ---------- 履歴との結びつき・通知の設定 ----------
alter table public.points_ledger add column ticket_id uuid references public.points_tickets (id);
-- 1枚のチケットに「消費」も「返還」も1回だけ（二重消費・二重返還をDBが止める）
create unique index points_ledger_one_spend_per_ticket  on public.points_ledger (ticket_id) where kind = 'spend';
create unique index points_ledger_one_refund_per_ticket on public.points_ledger (ticket_id) where kind = 'refund';

alter table public.user_settings add column notify_points boolean not null default true;

alter table public.points_meta            enable row level security;
alter table public.points_catalog         enable row level security;
alter table public.points_proposals       enable row level security;
alter table public.points_tickets         enable row level security;
alter table public.points_ticket_requests enable row level security;
alter table public.points_notices         enable row level security;
