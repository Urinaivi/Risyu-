-- お金の記録（段階2）：debts / payments / money_state / idempotency_keys / gas_calculation_settings
-- 相殺（offset_*）は段階3で追加し、残額の計算関数 debt_remaining / debt_has_history を置き換える。

-- 今後作る関数を、PUBLIC（誰でも）が実行できないようにする。
alter default privileges in schema public revoke execute on functions from public;

-- お金の情報が変わるたびに増える版番号（常に1行）。相殺の確認後に状況が変わったかを判定するのにも使う。
create table public.money_state (
  id      boolean primary key default true check (id),
  version bigint  not null default 0
);
insert into public.money_state default values;

-- 貸し借りの記録。paid_by = 会計者（立て替えた人。返してもらう側）、debtor_id = 返す人。
create table public.debts (
  id            uuid primary key default gen_random_uuid(),
  title         text    not null check (char_length(btrim(title)) between 1 and 50),
  paid_by       uuid    not null references public.users (id),
  debtor_id     uuid    not null references public.users (id),
  total_paid    integer not null check (total_paid between 1 and 1000000000),
  amount        integer not null check (amount >= 1),
  occurred_on   date    not null check (occurred_on between date '2000-01-01' and date '2100-12-31'),
  memo          text    not null default '' check (char_length(memo) <= 200),
  source        text    not null check (source in ('manual', 'gas', 'split')),
  source_detail jsonb   not null default '{}'::jsonb,
  version       integer not null default 1,
  created_by    uuid    not null references public.users (id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  deleted_at    timestamptz,
  deleted_by    uuid references public.users (id),
  check (amount <= total_paid),
  check (paid_by <> debtor_id),
  check ((deleted_at is null) = (deleted_by is null))
);
create index debts_occurred_idx on public.debts (occurred_on desc, created_at desc);
create index debts_debtor_idx on public.debts (debtor_id);

-- 返済。削除はせず、無効にする（voided_*）。
create table public.payments (
  id         uuid primary key default gen_random_uuid(),
  debt_id    uuid    not null references public.debts (id),
  amount     integer not null check (amount > 0),
  paid_on    date    not null check (paid_on between date '2000-01-01' and date '2100-12-31'),
  memo       text    not null default '' check (char_length(memo) <= 200),
  created_by uuid    not null references public.users (id),
  created_at timestamptz not null default now(),
  voided_at  timestamptz,
  voided_by  uuid references public.users (id),
  check ((voided_at is null) = (voided_by is null))
);
create index payments_debt_idx on public.payments (debt_id);

-- 二重送信の防止（同じ識別キーの再送には、最初の結果を返す）
create table public.idempotency_keys (
  user_id      uuid not null references public.users (id) on delete cascade,
  key          text not null check (char_length(key) between 8 and 100),
  request_hash text not null,
  status       integer not null,
  result       jsonb not null,
  created_at   timestamptz not null default now(),
  primary key (user_id, key)
);

-- ガソリン代の前回値（二人で共通。常に1行）。距離・燃費・単価は10倍した整数で保存する。
create table public.gas_calculation_settings (
  id                boolean primary key default true check (id),
  distance_tenths   integer not null check (distance_tenths between 1 and 1000000),
  efficiency_tenths integer not null check (efficiency_tenths between 1 and 1000),
  price_tenths      integer not null check (price_tenths between 1 and 100000),
  updated_by        uuid references public.users (id),
  updated_at        timestamptz not null default now()
);

-- 残額：元の額 − 有効な返済（段階3で相殺を加える）
create function public.debt_remaining(p_debt uuid) returns integer
language sql stable set search_path = ''
as $$
  select d.amount - coalesce((select sum(p.amount)::integer from public.payments p
                               where p.debt_id = d.id and p.voided_at is null), 0)
    from public.debts d where d.id = p_debt
$$;

-- 有効な返済（や相殺）が1件でもあるか（段階3で相殺を加える）
create function public.debt_has_history(p_debt uuid) returns boolean
language sql stable set search_path = ''
as $$
  select exists (select 1 from public.payments p where p.debt_id = p_debt and p.voided_at is null)
$$;

-- 返済の追加：削除済みの記録には追加できず、残額を超えてはいけない（同じ記録への同時追加は順番待ちにする）
create function public.payments_check_insert() returns trigger
language plpgsql set search_path = ''
as $$
begin
  perform 1 from public.debts where id = new.debt_id for update;
  if exists (select 1 from public.debts where id = new.debt_id and deleted_at is not null) then
    raise exception 'debt is deleted' using errcode = '23514';
  end if;
  if new.voided_at is null and public.debt_remaining(new.debt_id) < 0 then
    raise exception 'payment exceeds remaining amount' using errcode = '23514';
  end if;
  return new;
end
$$;
create trigger payments_check_insert
  after insert on public.payments
  for each row execute function public.payments_check_insert();

-- 返済は、無効にする以外の変更と削除を禁止する（履歴を残す）
create function public.payments_guard_change() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'payments cannot be deleted' using errcode = '23514';
  end if;
  if old.voided_at is not null then
    raise exception 'payment is already voided' using errcode = '23514';
  end if;
  if (new.debt_id, new.amount, new.paid_on, new.memo, new.created_by, new.created_at)
     is distinct from (old.debt_id, old.amount, old.paid_on, old.memo, old.created_by, old.created_at) then
    raise exception 'only voiding is allowed' using errcode = '23514';
  end if;
  return new;
end
$$;
create trigger payments_guard_change
  before update or delete on public.payments
  for each row execute function public.payments_guard_change();

-- 記録の変更：版番号と更新日時を自動で更新。有効な履歴がある記録は、項目名とメモ以外を変更できない。削除済みは変更不可。
create function public.debts_guard_update() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if old.deleted_at is not null then
    raise exception 'deleted debts cannot be changed' using errcode = '23514';
  end if;
  if public.debt_has_history(old.id) then
    if (new.amount, new.total_paid, new.paid_by, new.debtor_id, new.occurred_on, new.source, new.source_detail)
       is distinct from (old.amount, old.total_paid, old.paid_by, old.debtor_id, old.occurred_on, old.source, old.source_detail)
       or new.deleted_at is not null then
      raise exception 'debt has payments' using errcode = '23514';
    end if;
  end if;
  new.version := old.version + 1;
  new.updated_at := pg_catalog.now();
  return new;
end
$$;
create trigger debts_guard_update
  before update on public.debts
  for each row execute function public.debts_guard_update();

-- 記録そのものの物理削除は禁止（非表示にして残す）
create function public.debts_forbid_delete() returns trigger
language plpgsql set search_path = ''
as $$
begin
  raise exception 'debts cannot be deleted; hide them instead' using errcode = '23514';
end
$$;
create trigger debts_forbid_delete
  before delete on public.debts
  for each row execute function public.debts_forbid_delete();

-- 関数はアプリ（サーバー）の接続だけが実行できる
revoke execute on function public.debt_remaining(uuid), public.debt_has_history(uuid) from public;

alter table public.money_state              enable row level security;
alter table public.debts                    enable row level security;
alter table public.payments                 enable row level security;
alter table public.idempotency_keys         enable row level security;
alter table public.gas_calculation_settings enable row level security;
