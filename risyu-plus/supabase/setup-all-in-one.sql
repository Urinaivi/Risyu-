-- Risyu+ の初期セットアップ（自動生成。編集しないでください）
-- 使い方：Supabase の SQL Editor に、このファイルの中身を全部貼って Run を押す。
-- 空のDBに1回だけ実行します。途中で失敗したら、全部取り消されます。
begin;
create schema if not exists app_internal;
create table if not exists app_internal.migrations (
  version    text primary key,
  name       text not null,
  checksum   text not null,
  applied_at timestamptz not null default now()
);

-- ===== 20261202000100_foundation.sql =====
-- 基盤：すべてのテーブルで共通に使う、更新日時の自動更新。
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := pg_catalog.now();
  return new;
end;
$$;

comment on function public.set_updated_at() is
  '更新のたびに updated_at を現在時刻にするトリガー関数';
insert into app_internal.migrations (version, name, checksum) values ('20261202000100', '20261202000100_foundation.sql', 'af43d646e9a0b82e684092609f919df666c2727df08dbcddccf5e4ac940c58e0');

-- ===== 20261202000200_security_defaults.sql =====
-- セキュリティの既定値：ブラウザ向けの権限（anon / authenticated）には何も渡さない。
-- Supabase にはこの2つの役割があり、公開用のキーで接続したときに使われる。
-- このアプリのDBアクセスはサーバー経由だけなので、将来作るテーブルや関数も含めて権限を外す。
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    alter default privileges in schema public revoke all on tables from anon;
    alter default privileges in schema public revoke all on sequences from anon;
    alter default privileges in schema public revoke execute on functions from anon;
    revoke all on all tables in schema public from anon;
    revoke all on all functions in schema public from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    alter default privileges in schema public revoke all on tables from authenticated;
    alter default privileges in schema public revoke all on sequences from authenticated;
    alter default privileges in schema public revoke execute on functions from authenticated;
    revoke all on all tables in schema public from authenticated;
    revoke all on all functions in schema public from authenticated;
  end if;
end
$$;
insert into app_internal.migrations (version, name, checksum) values ('20261202000200', '20261202000200_security_defaults.sql', '068aa6d6201cfb4eb0203dab6ce18459797e42a483da129cf55d085c9dd27272');

-- ===== 20261202000300_auth.sql =====
-- 認証とアカウント：users / setup_status / invites / recovery_credentials / sessions / login_attempts

-- ユーザー（最大2名：管理者1名と彼氏1名）
create table public.users (
  id            uuid primary key default gen_random_uuid(),
  nickname      text not null check (char_length(nickname) between 1 and 20),
  nickname_key  text not null check (nickname_key = lower(nickname_key) and char_length(nickname_key) between 1 and 40),
  role          text not null check (role in ('admin', 'member')),
  password_hash text not null check (password_hash like '$argon2id$%'),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  -- 役割ごとに1名だけ。これで3人目はDBが必ず拒否する。
  constraint users_role_unique unique (role),
  constraint users_id_role_unique unique (id, role),
  constraint users_nickname_key_unique unique (nickname_key)
);

-- 初回セットアップの完了記録（常に1行だけ）
create table public.setup_status (
  id           boolean primary key default true check (id),
  completed_at timestamptz not null default now()
);

-- 招待コード（コードそのものは保存せず、ハッシュだけを保存する）
create table public.invites (
  id         uuid primary key default gen_random_uuid(),
  code_hash  text not null unique,
  created_by uuid not null references public.users (id),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at    timestamptz,
  used_by    uuid references public.users (id),
  revoked_at timestamptz,
  check (expires_at > created_at),
  check ((used_at is null) = (used_by is null))
);
-- 有効な（未使用で取り消されていない）招待は、同時に1件だけ。
create unique index invites_one_active
  on public.invites ((true)) where used_at is null and revoked_at is null;

-- 復旧キー（管理者の1件だけ。キーそのものは保存しない）
create table public.recovery_credentials (
  id         boolean primary key default true check (id),
  user_id    uuid not null,
  role       text not null default 'admin' check (role = 'admin'),
  key_hash   text not null check (key_hash like '$argon2id$%'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (user_id, role) references public.users (id, role) on delete cascade
);

-- ログインの状態（トークンはハッシュだけを保存する）
create table public.sessions (
  id           uuid primary key default gen_random_uuid(),
  token_hash   text not null unique,
  user_id      uuid not null references public.users (id) on delete cascade,
  created_at   timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  expires_at   timestamptz not null,
  check (expires_at > created_at)
);
create index sessions_user_id_idx on public.sessions (user_id);

-- 試行回数の制限（接続元やニックネームは、そのままでは保存せず、鍵付きハッシュにする）
create table public.login_attempts (
  bucket_hash       text primary key,
  failed_count      integer not null default 0 check (failed_count >= 0),
  window_started_at timestamptz not null default now(),
  locked_until      timestamptz,
  updated_at        timestamptz not null default now()
);

create trigger users_set_updated_at
  before update on public.users
  for each row execute function public.set_updated_at();
create trigger recovery_credentials_set_updated_at
  before update on public.recovery_credentials
  for each row execute function public.set_updated_at();

-- RLS：すべて有効にし、ポリシーは作らない。ブラウザ向けの役割からは何も読み書きできない。
alter table public.users                enable row level security;
alter table public.setup_status         enable row level security;
alter table public.invites              enable row level security;
alter table public.recovery_credentials enable row level security;
alter table public.sessions             enable row level security;
alter table public.login_attempts       enable row level security;
insert into app_internal.migrations (version, name, checksum) values ('20261202000300', '20261202000300_auth.sql', '8ec5aa382f3ade65ab4ae7f71d3c318dd1bada4d42022d77a51d0083fd532ccc');

-- ===== 20261202000400_money.sql =====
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
insert into app_internal.migrations (version, name, checksum) values ('20261202000400', '20261202000400_money.sql', '938fa6c23bc6bad93aa2818272829f2981ea8a7e87075cb0a3ddadfa0e2ff6ab');

-- ===== 20261203000100_offsets.sql =====
-- 相殺と取り消し（段階3）：offset_transactions / offset_allocations / offset_reversals / offset_reversal_lines
-- 残額：元の額 − 有効な返済 − （相殺の割当 − 取り消した分）

-- 相殺そのもの（追記のみ）
create table public.offset_transactions (
  id          uuid primary key default gen_random_uuid(),
  amount      integer not null check (amount > 0),
  executed_by uuid    not null references public.users (id),
  executed_at timestamptz not null default now()
);

-- どの記録にいくら割り当てたか（追記のみ）。seq は割り当てた順（取り消しは新しい順に戻す）
create table public.offset_allocations (
  id        uuid primary key default gen_random_uuid(),
  offset_id uuid    not null references public.offset_transactions (id),
  debt_id   uuid    not null references public.debts (id),
  seq       integer not null check (seq >= 1),
  amount    integer not null check (amount > 0),
  unique (offset_id, debt_id),
  unique (offset_id, seq)
);
create index offset_allocations_debt_idx on public.offset_allocations (debt_id);

-- 取り消し（追記のみ）。amount は片側で戻した額
create table public.offset_reversals (
  id          uuid primary key default gen_random_uuid(),
  offset_id   uuid    not null references public.offset_transactions (id),
  amount      integer not null check (amount > 0),
  executed_by uuid    not null references public.users (id),
  executed_at timestamptz not null default now()
);
create index offset_reversals_offset_idx on public.offset_reversals (offset_id);

create table public.offset_reversal_lines (
  id            uuid primary key default gen_random_uuid(),
  reversal_id   uuid    not null references public.offset_reversals (id),
  allocation_id uuid    not null references public.offset_allocations (id),
  amount        integer not null check (amount > 0),
  unique (reversal_id, allocation_id)
);
create index offset_reversal_lines_alloc_idx on public.offset_reversal_lines (allocation_id);

-- 割当のうち、まだ有効な額
create function public.allocation_valid(p_alloc uuid) returns integer
language sql stable set search_path = ''
as $$
  select a.amount - coalesce((select sum(l.amount)::integer from public.offset_reversal_lines l where l.allocation_id = a.id), 0)
    from public.offset_allocations a where a.id = p_alloc
$$;

-- 残額（返済と相殺を反映）。段階2の定義を置き換える。
create or replace function public.debt_remaining(p_debt uuid) returns integer
language sql stable set search_path = ''
as $$
  select d.amount
         - coalesce((select sum(p.amount)::integer from public.payments p
                      where p.debt_id = d.id and p.voided_at is null), 0)
         - coalesce((select sum(a.amount - coalesce((select sum(l.amount) from public.offset_reversal_lines l where l.allocation_id = a.id), 0))::integer
                       from public.offset_allocations a where a.debt_id = d.id), 0)
    from public.debts d where d.id = p_debt
$$;

-- 有効な返済か、有効な相殺の割当があるか。段階2の定義を置き換える。
create or replace function public.debt_has_history(p_debt uuid) returns boolean
language sql stable set search_path = ''
as $$
  select exists (select 1 from public.payments p where p.debt_id = p_debt and p.voided_at is null)
      or exists (select 1 from public.offset_allocations a
                  where a.debt_id = p_debt
                    and a.amount - coalesce((select sum(l.amount) from public.offset_reversal_lines l where l.allocation_id = a.id), 0) > 0)
$$;

-- 追記のみ：変更も削除も禁止
create function public.forbid_change() returns trigger
language plpgsql set search_path = ''
as $$
begin
  raise exception '% is append-only', tg_table_name using errcode = '23514';
end
$$;
create trigger offset_transactions_append_only before update or delete on public.offset_transactions
  for each row execute function public.forbid_change();
create trigger offset_allocations_append_only before update or delete on public.offset_allocations
  for each row execute function public.forbid_change();
create trigger offset_reversals_append_only before update or delete on public.offset_reversals
  for each row execute function public.forbid_change();
create trigger offset_reversal_lines_append_only before update or delete on public.offset_reversal_lines
  for each row execute function public.forbid_change();

-- 割当の追加：削除済みの記録には割り当てられず、残額を超えてはいけない（同じ記録への同時操作は順番待ち）
create function public.allocations_check_insert() returns trigger
language plpgsql set search_path = ''
as $$
begin
  perform 1 from public.debts where id = new.debt_id for update;
  if exists (select 1 from public.debts where id = new.debt_id and deleted_at is not null) then
    raise exception 'debt is deleted' using errcode = '23514';
  end if;
  if public.debt_remaining(new.debt_id) < 0 then
    raise exception 'allocation exceeds remaining amount' using errcode = '23514';
  end if;
  return new;
end
$$;
create trigger allocations_check_insert after insert on public.offset_allocations
  for each row execute function public.allocations_check_insert();

-- 取り消しの1行：同じ相殺の割当だけが対象で、割当額を超えて戻せない
create function public.reversal_lines_check_insert() returns trigger
language plpgsql set search_path = ''
as $$
declare
  v_alloc public.offset_allocations%rowtype;
  v_reversal_offset uuid;
begin
  select * into v_alloc from public.offset_allocations where id = new.allocation_id for update;
  select offset_id into v_reversal_offset from public.offset_reversals where id = new.reversal_id;
  if v_alloc.offset_id is distinct from v_reversal_offset then
    raise exception 'allocation belongs to another offset' using errcode = '23514';
  end if;
  if (select coalesce(sum(amount), 0) from public.offset_reversal_lines where allocation_id = new.allocation_id) + new.amount > v_alloc.amount then
    raise exception 'reversal exceeds allocation' using errcode = '23514';
  end if;
  return new;
end
$$;
create trigger reversal_lines_check_insert before insert on public.offset_reversal_lines
  for each row execute function public.reversal_lines_check_insert();

-- 相殺の整合（コミット時に確認）：双方の割当合計が相殺額と一致し、有効な額が双方で等しい
create function public.offset_check(p_offset uuid) returns void
language plpgsql set search_path = ''
as $$
declare
  t integer;
  sides integer;
  vals integer;
  ok boolean;
begin
  select amount into t from public.offset_transactions where id = p_offset;
  if t is null then return; end if;
  select count(*), count(distinct s.valid), coalesce(bool_and(s.total = t), false)
    into sides, vals, ok
    from (select d.debtor_id,
                 sum(a.amount) as total,
                 sum(a.amount - coalesce((select sum(l.amount) from public.offset_reversal_lines l where l.allocation_id = a.id), 0)) as valid
            from public.offset_allocations a
            join public.debts d on d.id = a.debt_id
           where a.offset_id = p_offset
           group by d.debtor_id) s;
  if sides <> 2 or vals <> 1 or not ok then
    raise exception 'offset is not balanced' using errcode = '23514';
  end if;
end
$$;

-- 取り消しの整合：戻した額の合計が、双方で amount ずつ
create function public.reversal_check(p_reversal uuid) returns void
language plpgsql set search_path = ''
as $$
declare
  r public.offset_reversals%rowtype;
  s integer;
begin
  select * into r from public.offset_reversals where id = p_reversal;
  if r.id is null then return; end if;
  select coalesce(sum(amount), 0) into s from public.offset_reversal_lines where reversal_id = p_reversal;
  if s <> 2 * r.amount then
    raise exception 'reversal lines do not match amount' using errcode = '23514';
  end if;
  perform public.offset_check(r.offset_id);
end
$$;

create function public.offset_trigger_offset() returns trigger language plpgsql set search_path = '' as
$$ begin perform public.offset_check(new.id); return null; end $$;
create function public.offset_trigger_allocation() returns trigger language plpgsql set search_path = '' as
$$ begin perform public.offset_check(new.offset_id); return null; end $$;
create function public.offset_trigger_reversal() returns trigger language plpgsql set search_path = '' as
$$ begin perform public.reversal_check(new.id); return null; end $$;
create function public.offset_trigger_reversal_line() returns trigger language plpgsql set search_path = '' as
$$ begin perform public.reversal_check(new.reversal_id); return null; end $$;

create constraint trigger offset_transactions_balanced after insert on public.offset_transactions
  deferrable initially deferred for each row execute function public.offset_trigger_offset();
create constraint trigger offset_allocations_balanced after insert on public.offset_allocations
  deferrable initially deferred for each row execute function public.offset_trigger_allocation();
create constraint trigger offset_reversals_balanced after insert on public.offset_reversals
  deferrable initially deferred for each row execute function public.offset_trigger_reversal();
create constraint trigger offset_reversal_lines_balanced after insert on public.offset_reversal_lines
  deferrable initially deferred for each row execute function public.offset_trigger_reversal_line();

revoke execute on function public.allocation_valid(uuid) from public;

alter table public.offset_transactions   enable row level security;
alter table public.offset_allocations    enable row level security;
alter table public.offset_reversals      enable row level security;
alter table public.offset_reversal_lines enable row level security;
insert into app_internal.migrations (version, name, checksum) values ('20261203000100', '20261203000100_offsets.sql', 'a4cf623fe53394090426a539fe2612e1d2a3daa7a074acdbe50b640de6b1e33a');

-- ===== 20261203000200_calendar_cycle.sql =====
-- カレンダーと生理管理（段階4）
-- calendar_memos：2人とも追加・編集・削除できる（実削除）
-- period_records：管理者だけが変更できる（権限はAPI側で確認）。期間の重なりはDBで拒否する
-- period_spotting_records：不正出血・少量出血の記録。予測計算には使わない

do $$
begin
  if to_regclass('public.calendar_memos') is null then
    create table public.calendar_memos (
      id         uuid primary key default gen_random_uuid(),
      memo_date  date    not null check (memo_date between date '2000-01-01' and date '2100-12-31'),
      body       text    not null check (char_length(btrim(body)) between 1 and 100),
      created_by uuid    not null references public.users (id),
      version    integer not null default 1,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
  end if;
end
$$;
create index if not exists calendar_memos_date_idx on public.calendar_memos (memo_date);

create table if not exists public.period_records (
  id         uuid primary key default gen_random_uuid(),
  start_date date not null check (start_date between date '2000-01-01' and date '2100-12-31'),
  end_date   date check (end_date is null or end_date >= start_date),
  created_by uuid    not null references public.users (id),
  version    integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint period_records_start_unique unique (start_date),
  -- 終了日が空（継続中）の記録は、それより後に別の記録があると重なるので、最新の1件にしか置けない
  constraint period_records_no_overlap
    exclude using gist (daterange(start_date, end_date, '[]') with &&)
);

create table if not exists public.period_spotting_records (
  id           uuid primary key default gen_random_uuid(),
  spotting_date date not null unique check (spotting_date between date '2000-01-01' and date '2100-12-31'),
  created_by   uuid not null references public.users (id),
  created_at   timestamptz not null default now()
);

create or replace function public.bump_version() returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.version := old.version + 1;
  new.updated_at := pg_catalog.now();
  return new;
end $$;

drop trigger if exists calendar_memos_bump on public.calendar_memos;
create trigger calendar_memos_bump before update on public.calendar_memos
  for each row execute function public.bump_version();
drop trigger if exists period_records_bump on public.period_records;
create trigger period_records_bump before update on public.period_records
  for each row execute function public.bump_version();

alter table public.calendar_memos           enable row level security;
alter table public.period_records           enable row level security;
alter table public.period_spotting_records  enable row level security;
insert into app_internal.migrations (version, name, checksum) values ('20261203000200', '20261203000200_calendar_cycle.sql', '80df6d3115bf2e0a05839f53dc006815d408be9cde00a109fe4059898aad241e');

-- ===== 20261203000300_calendar_compat.sql =====
-- 旧Stage4のcalendar_memosスキーマをStage5の形へ移行
DO $$
BEGIN
  IF to_regclass('public.calendar_memos') IS NOT NULL THEN
    ALTER TABLE public.calendar_memos ADD COLUMN IF NOT EXISTS memo_date date;
    ALTER TABLE public.calendar_memos ADD COLUMN IF NOT EXISTS body text;
    ALTER TABLE public.calendar_memos ADD COLUMN IF NOT EXISTS version integer;

    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'calendar_memos' AND column_name = 'date'
    ) THEN
      UPDATE public.calendar_memos SET memo_date = coalesce(memo_date, date) WHERE memo_date IS NULL;
    END IF;

    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'calendar_memos' AND column_name = 'text'
    ) THEN
      UPDATE public.calendar_memos SET body = coalesce(body, text, '') WHERE body IS NULL;
    END IF;

    UPDATE public.calendar_memos SET body = '' WHERE body IS NULL;
    UPDATE public.calendar_memos SET version = 1 WHERE version IS NULL;

    ALTER TABLE public.calendar_memos ALTER COLUMN memo_date SET NOT NULL;
    ALTER TABLE public.calendar_memos ALTER COLUMN body SET NOT NULL;
    ALTER TABLE public.calendar_memos ALTER COLUMN body SET DATA TYPE text;
    ALTER TABLE public.calendar_memos ALTER COLUMN version SET DEFAULT 1;
    ALTER TABLE public.calendar_memos ALTER COLUMN version SET NOT NULL;

    DROP TRIGGER IF EXISTS calendar_memos_guard_change ON public.calendar_memos;
    DROP TRIGGER IF EXISTS calendar_memos_set_updated_at ON public.calendar_memos;
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS calendar_memos_date_stage5_idx ON public.calendar_memos (memo_date);
insert into app_internal.migrations (version, name, checksum) values ('20261203000300', '20261203000300_calendar_compat.sql', 'd03338ef5cb1aaa4e201f59fffe843c5bfe82c9a283b74f1a4088c969ce7c322');

-- ===== 20261208000100_wishes.sql =====
-- ほしいもの（段階5）
-- 自分の分だけ編集でき、相手の分は閲覧のみ（権限はAPI側で確認）。削除は確認後に実削除。
-- 予算・価格合計は作らない。

create table public.wish_items (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null references public.users (id),
  name        text not null check (char_length(btrim(name)) between 1 and 50),
  image_url   text check (image_url is null or (char_length(image_url) <= 500 and image_url ~ '^https://')),
  product_url text check (product_url is null or (char_length(product_url) <= 500 and product_url ~ '^https?://')),
  price       integer check (price is null or price between 0 and 1000000000),
  category    text check (category is null or char_length(btrim(category)) between 1 and 20),
  memo        text not null default '' check (char_length(memo) <= 300),
  rating      smallint not null default 3 check (rating between 1 and 5),
  planned_on  date check (planned_on is null or planned_on between date '2000-01-01' and date '2100-12-31'),
  purchased   boolean not null default false,
  purchased_on date check (purchased_on is null or purchased_on between date '2000-01-01' and date '2100-12-31'),
  version     integer not null default 1,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  -- 未購入なら購入日は空
  constraint wish_items_unpurchased_no_date check (purchased or purchased_on is null)
);
create index wish_items_owner_idx on public.wish_items (owner_id);

create trigger wish_items_bump before update on public.wish_items
  for each row execute function public.bump_version();

alter table public.wish_items enable row level security;
insert into app_internal.migrations (version, name, checksum) values ('20261208000100', '20261208000100_wishes.sql', '399e9d5ed53a186a9185f7314020e7fcd123bace1121fdf909eb6b3752a51c52');

-- ===== 20261208000200_letters_profile.sql =====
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
insert into app_internal.migrations (version, name, checksum) values ('20261208000200', '20261208000200_letters_profile.sql', '81d1f132045faf9ca438e7d6dcef3d6d52530c927806308bf6cb5f769d6d1d27');

-- ===== 20261211000100_theme_color.sql =====
-- テーマカラー：自分の画面の色を、好きな色にできる（#rrggbb。未設定ならアプリの標準色）
alter table public.user_settings
  add column theme_color text
  constraint user_settings_theme_color_check check (theme_color is null or theme_color ~ '^#[0-9a-f]{6}$');
insert into app_internal.migrations (version, name, checksum) values ('20261211000100', '20261211000100_theme_color.sql', 'a36cb52b619941f9c080d8155541959ab67c747db0f6e7887c8c98c6ef29b798');

-- ===== 20261211000200_push_and_letter_edit.sql =====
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
insert into app_internal.migrations (version, name, checksum) values ('20261211000200', '20261211000200_push_and_letter_edit.sql', '7c034ba34509238eec72a5d1c4303af5e2e485023fd9d4743e0d5f079e1d0f85');

-- ===== 20261213000100_points_core.sql =====
-- 我らのポイカツ（その1）：週間目標・日ごとのクリア・ポイント履歴
-- ポイントの残高は、points_ledger（履歴）の合計だけで決まる。残高を直接書き換える場所は無く、
-- 履歴は追加するだけで、あとから書き換えたり消したりできない。

-- ---------- 週間目標 ----------
-- 週は月曜はじまり。1人1週に1件。一度決めたら変更も削除もできない。
create table public.points_weekly_goals (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.users (id),
  week_start  date not null check (extract(isodow from week_start) = 1),
  daily_limit  integer check (daily_limit between 1 and 10000000),
  weekly_limit integer check (weekly_limit between 1 and 100000000),
  created_at  timestamptz not null default now(),
  constraint points_goal_one_per_week unique (user_id, week_start),
  constraint points_goal_has_limit check (daily_limit is not null or weekly_limit is not null)
);

create function public.points_immutable() returns trigger
language plpgsql set search_path = ''
as $$
begin
  raise exception '% rows cannot be changed or deleted', tg_table_name using errcode = '23000';
end $$;

create trigger points_weekly_goals_immutable before update or delete on public.points_weekly_goals
  for each row execute function public.points_immutable();

-- ---------- 日ごとのクリア ----------
-- 1人1日に1件（cleared が true=クリア済み／false=取り消し）
create table public.points_daily_clears (
  user_id    uuid not null references public.users (id),
  day        date not null check (day >= date '2000-01-01'),
  cleared    boolean not null,
  updated_by uuid not null references public.users (id),
  updated_at timestamptz not null default now(),
  primary key (user_id, day)
);

-- ---------- ポイント履歴 ----------
create table public.points_ledger (
  id            uuid primary key default gen_random_uuid(),
  seq           bigserial unique,
  user_id       uuid not null references public.users (id),
  kind          text not null check (kind in ('earn', 'adjust', 'spend', 'refund')),
  amount        integer not null check (amount <> 0),
  balance_after integer not null,
  for_date      date,
  note          text not null check (char_length(note) between 1 and 200),
  created_by    uuid not null references public.users (id),
  created_at    timestamptz not null default now(),
  -- クリア由来の獲得・修正には、必ず対象の日付がある
  constraint points_ledger_date_for_clear check ((kind in ('earn', 'adjust')) = (for_date is not null) or kind in ('spend', 'refund'))
);
create index points_ledger_user_idx on public.points_ledger (user_id, seq desc);
-- 同じ日のクリアで「獲得」が2回入ることを、DBが止める（二重付与の防止）
create unique index points_ledger_one_earn_per_day on public.points_ledger (user_id, for_date) where kind = 'earn';

create trigger points_ledger_immutable before update or delete on public.points_ledger
  for each row execute function public.points_immutable();

alter table public.points_weekly_goals enable row level security;
alter table public.points_daily_clears enable row level security;
alter table public.points_ledger       enable row level security;
insert into app_internal.migrations (version, name, checksum) values ('20261213000100', '20261213000100_points_core.sql', '81f3bfb0869548ec349d91fe736470a8b2565307881555541f36bca84976ceba');

-- ===== 20261213000200_points_tickets.sql =====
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
insert into app_internal.migrations (version, name, checksum) values ('20261213000200', '20261213000200_points_tickets.sql', 'f514efa4af1c853c400606b7bd908b03058de85511c2187a95ae7b9557ffb6e2');

-- ===== 20261214000100_money_time_gas_routes.sql =====
-- お金の記録に「時分」を追加（これまでの記録は時分なし＝空のまま）と、ガソリン代の距離テンプレ

alter table public.debts add column occurred_time time without time zone;

-- 履歴のある記録は項目名とメモ以外を変えられない決まりに、時分も加える
create or replace function public.debts_guard_update() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if old.deleted_at is not null then
    raise exception 'deleted debts cannot be changed' using errcode = '23514';
  end if;
  if public.debt_has_history(old.id) then
    if (new.amount, new.total_paid, new.paid_by, new.debtor_id, new.occurred_on, new.occurred_time, new.source, new.source_detail)
       is distinct from (old.amount, old.total_paid, old.paid_by, old.debtor_id, old.occurred_on, old.occurred_time, old.source, old.source_detail)
       or new.deleted_at is not null then
      raise exception 'debt has payments' using errcode = '23514';
    end if;
  end if;
  new.version := old.version + 1;
  new.updated_at := pg_catalog.now();
  return new;
end
$$;

-- ガソリン代の距離テンプレ（二人で共通）。距離は10倍した整数で保存する
create table public.gas_routes (
  id              uuid primary key default gen_random_uuid(),
  name            text not null check (char_length(name) between 1 and 30),
  distance_tenths integer not null check (distance_tenths between 1 and 1000000),
  created_by      uuid references public.users (id),
  created_at      timestamptz not null default now()
);
alter table public.gas_routes enable row level security;
insert into app_internal.migrations (version, name, checksum) values ('20261214000100', '20261214000100_money_time_gas_routes.sql', '69207431ae84ca319e8bc9d04f2edc9f7377d9b7cf30ae35bf3c98479c16d01c');

-- ===== 20261214000200_wish_images.sql =====
-- ほしいものの画像：端末で小さくした画像を、このDBに保存する（画像URLを自分で探さなくてよくする）
create table public.wish_images (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null references public.users (id),
  mime       text not null check (mime = 'image/jpeg'),
  data       text not null check (char_length(data) between 100 and 400000),   -- base64
  created_at timestamptz not null default now()
);
create index wish_images_owner_idx on public.wish_images (owner_id, created_at);
alter table public.wish_images enable row level security;

-- ほしいものの image_url は、https のURL か、この保存画像のURLだけ
alter table public.wish_items drop constraint wish_items_image_url_check;
alter table public.wish_items add constraint wish_items_image_url_check check (
  image_url is null or (char_length(image_url) <= 500 and (
    image_url ~ '^https://' or image_url ~ '^/api/wish-images/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  ))
);
insert into app_internal.migrations (version, name, checksum) values ('20261214000200', '20261214000200_wish_images.sql', 'ccd216596490b995221062c777bb9231bc3ea49bdd1bae50cdafed1dc04766a3');

-- ===== 20261215000100_gacha_core.sql =====
-- ガチャ（その1）：ガチャチケット・抽選・天井・履歴・所持パーツ・ログインボーナス・デイリークエスト
-- チケットの残高は gacha_wallets、増減の履歴は gacha_ledger（追加するだけで、書き換え・削除はできない）。
-- 抽選・チケット・天井は、すべてサーバー側のトランザクションの中で更新する。ブラウザからDBへ直接は書けない（RLS有効・ポリシー無し）。

create table public.gacha_wallets (
  user_id    uuid primary key references public.users (id),
  tickets    integer not null default 0 check (tickets >= 0),
  pity       integer not null default 0 check (pity between 0 and 99),   -- 全テーマ共通の天井カウント
  updated_at timestamptz not null default now()
);

create table public.gacha_ledger (
  id            uuid primary key default gen_random_uuid(),
  seq           bigserial unique,
  user_id       uuid not null references public.users (id),
  delta         integer not null check (delta <> 0),
  balance_after integer not null check (balance_after >= 0),
  reason        text not null check (reason in ('draw_single', 'draw_ten', 'duplicate', 'login', 'login_milestone', 'quest', 'quest_all', 'admin')),
  ref           text check (char_length(ref) <= 120),   -- 二重付与を止めるための印（例: login:2026-12-15）
  created_at    timestamptz not null default now()
);
create index gacha_ledger_user_idx on public.gacha_ledger (user_id, seq desc);
create unique index gacha_ledger_ref_once on public.gacha_ledger (user_id, ref) where ref is not null;
create trigger gacha_ledger_immutable before update or delete on public.gacha_ledger
  for each row execute function public.points_immutable();

create table public.gacha_themes (
  id         text primary key check (id ~ '^[a-z0-9-]{1,40}$'),
  name       text not null check (char_length(btrim(name)) between 1 and 40),
  description text check (char_length(description) <= 200),
  kind       text not null check (kind in ('event', 'permanent')),
  image_path text check (char_length(image_path) <= 300),
  starts_at  timestamptz not null,
  ends_at    timestamptz check (ends_at is null or ends_at > starts_at),
  sort_order integer not null default 0,
  published  boolean not null default false
);

create table public.gacha_parts (
  id          text primary key check (id ~ '^[a-z0-9-]{1,60}$'),
  theme_id    text not null references public.gacha_themes (id),
  name        text not null check (char_length(btrim(name)) between 1 and 40),
  description text check (char_length(description) <= 200),
  category    text not null check (category in ('back_hair','front_hair','eyes','mouth','cheek','top','bottom','onepiece','shoes','hair_acc','acc')),
  rarity      text not null check (rarity in ('N','R','SR','SSR','SECRET')),
  image_path  text check (char_length(image_path) <= 300),
  layer_order integer not null default 0,
  in_pool     boolean not null default true,
  sort_order  integer not null default 0
);
create index gacha_parts_theme_idx on public.gacha_parts (theme_id, rarity);

create table public.gacha_rates (   -- 通常枠(normal)と10連最終枠(guaranteed)
  slot    text not null check (slot in ('normal', 'guaranteed')),
  rarity  text not null check (rarity in ('N','R','SR','SSR','SECRET')),
  percent numeric(7,4) not null check (percent >= 0 and percent <= 100),
  primary key (slot, rarity)
);

-- ログインボーナス・クエストの設定（1行だけ）。値は管理者が変えられる。
create table public.gacha_settings (
  id             boolean primary key default true check (id),
  login_base     integer not null check (login_base between 0 and 100000),
  login_step     integer not null check (login_step between 0 and 100000),   -- 連続1日ぶん増える量
  login_step_max integer not null check (login_step_max between 0 and 365),  -- 何日目まで増えるか
  milestones     jsonb   not null,                                           -- {"7": 300, ...} 連続日数 → 追加チケット
  quest_reward   integer not null check (quest_reward between 0 and 100000),
  quest_all_bonus integer not null check (quest_all_bonus between 0 and 100000)
);

-- 同じ操作の再送で、二重に消費・付与しないための記録
create table public.gacha_draw_requests (
  user_id    uuid not null references public.users (id),
  request_id uuid not null,
  result     jsonb not null,
  created_at timestamptz not null default now(),
  primary key (user_id, request_id)
);

create table public.gacha_draw_history (   -- 直近100件だけ残す
  id         bigserial primary key,
  user_id    uuid not null references public.users (id),
  theme_id   text not null references public.gacha_themes (id),
  part_id    text not null references public.gacha_parts (id),
  rarity     text not null check (rarity in ('N','R','SR','SSR','SECRET')),
  guarantee  text not null default 'none' check (guarantee in ('none', 'rplus', 'pity')),
  ssr_kind   text check (ssr_kind in ('normal', 'pity')),
  created_at timestamptz not null default now()
);
create index gacha_draw_history_user_idx on public.gacha_draw_history (user_id, id desc);

create table public.gacha_items (
  user_id uuid not null references public.users (id),
  part_id text not null references public.gacha_parts (id),
  count   integer not null default 1 check (count >= 1),
  primary key (user_id, part_id)
);

-- 連続ログイン
create table public.gacha_login (
  user_id   uuid primary key references public.users (id),
  streak    integer not null check (streak >= 1),
  best      integer not null check (best >= 1),
  last_date date not null
);

-- デイリークエストの受け取り（1人・1日・1種類に1回）。quest = 'points' | 'draw' | 'write'
create table public.gacha_quest_claims (
  user_id uuid not null references public.users (id),
  day     date not null,
  quest   text not null check (quest in ('points', 'draw', 'write')),
  primary key (user_id, day, quest)
);

alter table public.gacha_wallets enable row level security;
alter table public.gacha_ledger enable row level security;
alter table public.gacha_themes enable row level security;
alter table public.gacha_parts enable row level security;
alter table public.gacha_rates enable row level security;
alter table public.gacha_settings enable row level security;
alter table public.gacha_draw_requests enable row level security;
alter table public.gacha_draw_history enable row level security;
alter table public.gacha_items enable row level security;
alter table public.gacha_login enable row level security;
alter table public.gacha_quest_claims enable row level security;
insert into app_internal.migrations (version, name, checksum) values ('20261215000100', '20261215000100_gacha_core.sql', '71499b0217c53f0452110d54551b40e90c34e8ec1d46612eff33ed415e5cb065');

-- ===== 20261215000200_gacha_avatar.sql =====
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
insert into app_internal.migrations (version, name, checksum) values ('20261215000200', '20261215000200_gacha_avatar.sql', '47b2c6a647c314e744d08bae681eb19aaffb05b8869bfab0c2f9d9719f64eaf9');

-- ===== 20261215000300_gacha_admin.sql =====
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
insert into app_internal.migrations (version, name, checksum) values ('20261215000300', '20261215000300_gacha_admin.sql', 'd58bb52bb240c8f74e1145bb788024f7498fbdc7c25c2646ff8b19ad34b38925');

-- ===== 20261215000400_gacha_rescue.sql =====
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
insert into app_internal.migrations (version, name, checksum) values ('20261215000400', '20261215000400_gacha_rescue.sql', '48a878825799dc6248b117621a612dbd7996ba4dcad2faa967cdb11944700542');

-- ===== 20261216000100_gacha_trade.sql =====
-- ガチャ（売却と二人間の交換）
-- ・ダブりは自動でチケットにしない。持っている個数だけ増える（売るのは本人が操作したときだけ）
-- ・交換は、複数のアイテム・個数を、双方が出し合う形にする。成立は双方の承認がそろったときだけ

-- 交換の中身（1つの交換に、渡す側・もらう側のアイテムが何行かつく）
create table public.gacha_exchange_items (
  exchange_id uuid    not null references public.gacha_exchanges (id),
  side        text    not null check (side in ('give', 'want')),   -- give = 申請した人が渡す / want = 相手が渡す
  part_id     text    not null references public.gacha_parts (id),
  qty         integer not null check (qty between 1 and 99),
  primary key (exchange_id, side, part_id)
);
create index gacha_exchange_items_part_idx on public.gacha_exchange_items (part_id);

-- いままでの1個ずつの交換を、新しい形に写してから、古い列をなくす
insert into public.gacha_exchange_items (exchange_id, side, part_id, qty)
  select id, 'give', give_part, 1 from public.gacha_exchanges;
insert into public.gacha_exchange_items (exchange_id, side, part_id, qty)
  select id, 'want', want_part, 1 from public.gacha_exchanges;
alter table public.gacha_exchanges drop constraint gacha_exchanges_two_parts;
alter table public.gacha_exchanges drop column give_part;
alter table public.gacha_exchanges drop column want_part;

-- 売却の履歴（消せない・書き換えられない）
create table public.gacha_sales (
  id         uuid primary key default gen_random_uuid(),
  batch_id   uuid    not null,                    -- 1回の売却操作（二重送信を防ぐ）
  user_id    uuid    not null references public.users (id),
  part_id    text    not null references public.gacha_parts (id),
  qty        integer not null check (qty between 1 and 9999),
  unit       integer not null check (unit >= 0),   -- 売ったときの1個あたりのチケット
  total      integer not null check (total >= 0),
  created_at timestamptz not null default now()
);
create unique index gacha_sales_batch_part on public.gacha_sales (batch_id, part_id);
create index gacha_sales_user_idx on public.gacha_sales (user_id, created_at desc);
create trigger gacha_sales_immutable before update or delete on public.gacha_sales
  for each row execute function public.points_immutable();

-- チケット履歴の理由に「sale」を追加
alter table public.gacha_ledger drop constraint gacha_ledger_reason_check;
alter table public.gacha_ledger add constraint gacha_ledger_reason_check
  check (reason in ('draw_single', 'draw_ten', 'duplicate', 'login', 'login_milestone', 'quest', 'quest_all', 'admin', 'event', 'sale'));

alter table public.gacha_exchange_items enable row level security;
alter table public.gacha_sales enable row level security;
insert into app_internal.migrations (version, name, checksum) values ('20261216000100', '20261216000100_gacha_trade.sql', '9d9fc4e279e91103000943656c7472d643b33126948b01e1b974d55907137be8');

-- ===== 20261216000200_gacha_quests.sql =====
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
insert into app_internal.migrations (version, name, checksum) values ('20261216000200', '20261216000200_gacha_quests.sql', 'a644a977f4f79c80fa1233fb31d3eae0807cc5c9adfd1b0bdcf806d46358ff17');

-- ===== 20261216000300_gacha_avatar_v2.sql =====
-- ガチャ（新しいアバター仕様）
-- ・キャンバス 143×146 のベースボディ。パーツは大きさの決まりなし（PNG・GIF）で、管理者が位置・大きさ・角度（座標）を決める
-- ・カテゴリに「眉」「オーラ」を追加し、「髪飾り」はアクセサリーにまとめる
-- ・コーデは何件でも保存でき、同じ名前は付けられない

-- パーツの位置（キャンバスの座標）。空なら、キャンバス全体に収まるように表示する
alter table public.gacha_parts
  add column px  integer,
  add column py  integer,
  add column pw  integer,
  add column ph  integer,
  add column prot integer,
  add constraint gacha_parts_place_all check ((px is null) = (py is null) and (px is null) = (pw is null) and (px is null) = (ph is null)),
  add constraint gacha_parts_place_range check (
    (px is null or (px between -2000 and 2000 and py between -2000 and 2000 and pw between 1 and 4000 and ph between 1 and 4000))
    and (prot is null or prot between -180 and 180));

-- 「髪飾り」→「アクセサリー」、カテゴリの種類を入れ替え
update public.gacha_parts set category = 'acc' where category = 'hair_acc';
alter table public.gacha_parts drop constraint gacha_parts_category_check;
alter table public.gacha_parts add constraint gacha_parts_category_check
  check (category in ('back_hair','front_hair','eyes','brow','mouth','cheek','top','bottom','onepiece','shoes','acc','aura'));

-- 画像：PNG・GIF・JPEG（パーツは大きいものも使える）
alter table public.gacha_images drop constraint gacha_images_mime_check;
alter table public.gacha_images add constraint gacha_images_mime_check check (mime in ('image/jpeg', 'image/png', 'image/gif'));
alter table public.gacha_images drop constraint gacha_images_data_check;
alter table public.gacha_images add constraint gacha_images_data_check check (char_length(data) between 100 and 3000000);

-- コーデ：件数の上限をなくす。同じ名前は登録できない
drop trigger gacha_outfits_limit on public.gacha_outfits;
drop function public.gacha_outfits_limit();
update public.gacha_outfits o set name = left(o.name, 16) || '(' || d.rn || ')'
  from (select id, row_number() over (partition by user_id, name order by created_at, id) as rn from public.gacha_outfits) d
 where o.id = d.id and d.rn > 1;
create unique index gacha_outfits_name_once on public.gacha_outfits (user_id, name);
insert into app_internal.migrations (version, name, checksum) values ('20261216000300', '20261216000300_gacha_avatar_v2.sql', '2b256971b1d7534329dd6981afd21761de197e7529efdc54ab8f5b68d8cff424');

-- ===== 20261217000100_gacha_polish.sql =====
-- ガチャ⑦：売却価格を管理画面で変えられるようにする／オーラの「単独だけ」設定
alter table public.gacha_settings
  add column sale_prices jsonb not null default '{"N":5,"R":10,"SR":20,"SSR":50,"SECRET":100}'::jsonb;
alter table public.gacha_settings
  add constraint gacha_settings_sale_prices_ok check (
    jsonb_typeof(sale_prices) = 'object'
    and sale_prices ?& array['N','R','SR','SSR','SECRET']
    and (sale_prices->>'N')::int between 0 and 100000
    and (sale_prices->>'R')::int between 0 and 100000
    and (sale_prices->>'SR')::int between 0 and 100000
    and (sale_prices->>'SSR')::int between 0 and 100000
    and (sale_prices->>'SECRET')::int between 0 and 100000);

-- オーラのうち「これを着るとほかのオーラは外れる」ものの印
alter table public.gacha_parts add column aura_solo boolean not null default false;
insert into app_internal.migrations (version, name, checksum) values ('20261217000100', '20261217000100_gacha_polish.sql', '8bccd0e85c8eac79eb865ec433722379fc483c2e454d2fc7d648d94ab2a311ff');

-- ===== 20261217000200_gacha_dress_draft.sql =====
-- ガチャ⑦：着せ替えの途中の下書き（保存前に画面を閉じても、続きから再開できる）。本人の分だけ、1人1件
create table public.gacha_dress_drafts (
  user_id    uuid primary key references public.users (id),
  items      jsonb not null check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) <= 40),
  base       jsonb not null check (jsonb_typeof(base) = 'array' and jsonb_array_length(base) <= 40),   -- 下書きを作ったときの、保存済みの装備
  updated_at timestamptz not null default now()
);
alter table public.gacha_dress_drafts enable row level security;
insert into app_internal.migrations (version, name, checksum) values ('20261217000200', '20261217000200_gacha_dress_draft.sql', '90cdc65d1b7fed7f4b57a5bae789d77e819a8131c65ddc7df6a4e0551ca3bb0a');

-- ===== 20261217000300_gacha_avatar_admin.sql =====
-- ガチャ⑧：アバター管理（初期装備の設定・表情セット）
-- 初期装備：null なら、組み込みの初期4点（基本の後ろ髪・目・口・前髪）
alter table public.gacha_settings add column default_items jsonb
  check (default_items is null or (jsonb_typeof(default_items) = 'array' and jsonb_array_length(default_items) <= 40));

-- 表情セット：にこっ／楽しい／かなしい／おこる／すねる。目・眉・ほっぺ・口のパーツを指定する。空（null）なら「いま着けているもの」のまま
create table public.gacha_expressions (
  key        text primary key check (key in ('nico', 'fun', 'sad', 'angry', 'sulk')),
  eyes_part  text references public.gacha_parts (id),
  brow_part  text references public.gacha_parts (id),
  cheek_part text references public.gacha_parts (id),
  mouth_part text references public.gacha_parts (id),
  updated_at timestamptz not null default now()
);
alter table public.gacha_expressions enable row level security;
insert into app_internal.migrations (version, name, checksum) values ('20261217000300', '20261217000300_gacha_avatar_admin.sql', '7773f6250cdb905fadb4dffe0b251f4c6c0532d6ad647d2d497a9c4d7a1a8867');

-- ===== 20261217000400_gacha_quest_kinds.sql =====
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
insert into app_internal.migrations (version, name, checksum) values ('20261217000400', '20261217000400_gacha_quest_kinds.sql', '28d6f872cb807894471e9dd336900cce950fd423d1416ef7bc4341ab2a9ab032');

-- ===== 20261219000100_letters_body_optional.sql =====
-- お便りの本文を任意にする（空でも送れる）
alter table public.letters drop constraint if exists letters_body_check;
alter table public.letters add constraint letters_body_check check (char_length(btrim(body)) <= 1000);
insert into app_internal.migrations (version, name, checksum) values ('20261219000100', '20261219000100_letters_body_optional.sql', '708ba6c5b9ee97e1a7998ac00a9292939cdaabb47b76ff17a773ac82e4aa5666');

-- ===== 20261219000200_period_day_details.sql =====
-- 生理の日ごとの詳細（量・イライラ度・体調）。生理の期間は period_records のまま、その日の中身だけを持つ
create table public.period_day_details (
  day          date primary key check (day between date '2000-01-01' and date '2100-12-31'),
  flow         text check (flow is null or flow in ('heavy', 'normal', 'light')),
  irritability smallint check (irritability is null or irritability between 0 and 100),
  symptoms     text[] not null default '{}' check (symptoms <@ array['headache', 'cramps', 'backache', 'tired']::text[]),
  updated_by   uuid not null references public.users (id),
  updated_at   timestamptz not null default now()
);
alter table public.period_day_details enable row level security;
insert into app_internal.migrations (version, name, checksum) values ('20261219000200', '20261219000200_period_day_details.sql', '28ab870057512694f8e7f6ee10c39b2685b7a3166890a9d1c2c5eadd37857a64');

-- ===== 20261222000100_points_week_clears.sql =====
-- ポイカツ：1週間の目標のクリア確認（週が終わったあとに確認して、クリアなら「週間ボーナス」のポイントが付く）
create table public.points_week_clears (
  user_id    uuid not null references public.users (id),
  week_start date not null check (extract(isodow from week_start) = 1),   -- 月曜はじまり
  cleared    boolean not null,
  updated_by uuid not null references public.users (id),
  updated_at timestamptz not null default now(),
  primary key (user_id, week_start)
);
alter table public.points_week_clears enable row level security;

-- ポイント履歴に、週間ボーナス用の種類 'bonus'（対象は、その週の月曜の日付）を足す
alter table public.points_ledger drop constraint points_ledger_kind_check;
alter table public.points_ledger add constraint points_ledger_kind_check check (kind in ('earn', 'adjust', 'spend', 'refund', 'bonus'));
alter table public.points_ledger drop constraint points_ledger_date_for_clear;
alter table public.points_ledger add constraint points_ledger_date_for_clear
  check ((kind in ('earn', 'adjust')) = (for_date is not null) or kind in ('spend', 'refund', 'bonus'));
insert into app_internal.migrations (version, name, checksum) values ('20261222000100', '20261222000100_points_week_clears.sql', 'a1adb6dc308e2b18bfc0e4502105914fcfdf3b566d7cb9e89ec616c936b36405');

-- ===== 20261222000200_gacha_minigame.sql =====
-- ミニゲーム「ほしキャッチ」：ふたりで点数を競って、ガチャチケットをもらう
create table public.gacha_minigame_plays (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.users (id),
  day         date not null,                       -- 日本時間のその日（同じ日は、ふたりとも同じ並びで遊ぶ）
  started_at  timestamptz not null default now(),
  finished_at timestamptz,
  score       integer check (score between 0 and 1000),
  tickets     integer not null default 0 check (tickets between 0 and 1000),
  check ((finished_at is null) = (score is null))
);
create index gacha_minigame_plays_user_day on public.gacha_minigame_plays (user_id, day);
alter table public.gacha_minigame_plays enable row level security;

-- チケットの履歴に、ミニゲーム用の理由を足す
alter table public.gacha_ledger drop constraint gacha_ledger_reason_check;
alter table public.gacha_ledger add constraint gacha_ledger_reason_check
  check (reason in ('draw_single', 'draw_ten', 'duplicate', 'login', 'login_milestone', 'quest', 'quest_all', 'admin', 'event', 'sale', 'minigame', 'minigame_win'));
insert into app_internal.migrations (version, name, checksum) values ('20261222000200', '20261222000200_gacha_minigame.sql', 'd48fe2815ef8a0e28ca7b114b91f471ce6be449eca5c4921836b1c6a6c9a3935');

-- ===== 20261224000100_minigame_games.sql =====
-- ミニゲームを3種類にする（ほしキャッチ・おぼえてタップ・ぴったりストップ）
alter table public.gacha_minigame_plays add column game text not null default 'catch' check (game in ('catch', 'memory', 'timing'));
drop index if exists public.gacha_minigame_plays_user_day;
create index gacha_minigame_plays_user_day on public.gacha_minigame_plays (user_id, day, game);
insert into app_internal.migrations (version, name, checksum) values ('20261224000100', '20261224000100_minigame_games.sql', '241d2b962f447d47c15afca88fa01ba0d0ef0e13e7106a88bbaffe1da83c125c');

-- ===== 20261224000200_gacha_rates_pity.sql =====
-- 天井（100回目）の確率も、管理画面で決められるようにする（SSR・SECRETなど）
alter table public.gacha_rates drop constraint gacha_rates_slot_check;
alter table public.gacha_rates add constraint gacha_rates_slot_check check (slot in ('normal', 'guaranteed', 'pity'));
insert into app_internal.migrations (version, name, checksum) values ('20261224000200', '20261224000200_gacha_rates_pity.sql', '0d15fd67029756259dc1a995f6cd53bf3ee992b3f448c9332f58bc1887bbd4d1');

-- ===== 20261229000100_barista.sql =====
-- ミニゲーム「バリスタEveryday」：1プレイ＝お客さん1人。1日3回まで
create table public.barista_plays (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.users (id),
  day           date not null,                       -- 日本時間のその日
  started_at    timestamptz not null default now(),
  finished_at   timestamptz,
  customer      text not null,                       -- お客さん（来店回数は、これの数で数える）
  mood          text not null,                       -- その日の気分
  rank_at_start integer not null check (rank_at_start between 1 and 10),
  asked         text[] not null default '{}',        -- した質問（最大3つ）
  drink         jsonb,
  ops           jsonb,
  satisfaction  integer check (satisfaction between 0 and 100),
  grade         text check (grade in ('S', 'A', 'B', 'C', 'D')),
  exp           integer not null default 0 check (exp between 0 and 1000),
  tickets       integer not null default 0 check (tickets between 0 and 10000),
  check (cardinality(asked) <= 3),
  check ((finished_at is null) = (satisfaction is null))
);
create index barista_plays_user_day on public.barista_plays (user_id, day);
alter table public.barista_plays enable row level security;
insert into app_internal.migrations (version, name, checksum) values ('20261229000100', '20261229000100_barista.sql', '8e4dcd6e1c646f0005353b380cebf1fe3e97b67bd1f15727c7818090cf231031');

-- ===== 20261230000100_mahjong.sql =====
-- ミニゲーム「ふたり麻雀」：ふたりがそれぞれのスマホで対戦する。盤面（山・手牌）はサーバーだけが持つ
create table public.mahjong_games (
  id          uuid primary key default gen_random_uuid(),
  day         date not null,                                   -- はじまった日（日本時間）
  host_id     uuid not null references public.users (id),      -- 席0（さいしょに待っていた人）
  guest_id    uuid references public.users (id),               -- 席1
  status      text not null default 'waiting' check (status in ('waiting', 'playing', 'done', 'cancelled')),
  state       jsonb,                                           -- 盤面（山・手牌をふくむ。画面にはそのまま出さない）
  version     integer not null default 0,                      -- 1回操作するごとに +1（同時操作の防止）
  winner_id   uuid references public.users (id),
  tickets     jsonb not null default '{}'::jsonb,              -- 終了時に渡したチケット { ユーザーID: 枚数 }
  closed_by   uuid[] not null default '{}',                    -- 結果画面を閉じた人
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  finished_at timestamptz,
  check (guest_id is null or guest_id <> host_id),
  check (status <> 'playing' or (guest_id is not null and state is not null))
);
create index mahjong_games_day on public.mahjong_games (day);
create index mahjong_games_active on public.mahjong_games (status);
alter table public.mahjong_games enable row level security;
insert into app_internal.migrations (version, name, checksum) values ('20261230000100', '20261230000100_mahjong.sql', '6124feb73d38fef45f6400ca379497a891de54ae7e50ddade61be5d0836dbf8e');

-- ===== 20270102000100_item_acquired_at.sql =====
-- 「新しく手に入れたアイテム」に赤丸を出すため、はじめて手に入れた日時を残す（既存の行は、この更新をした日時になる）
alter table public.gacha_items add column acquired_at timestamptz not null default now();
insert into app_internal.migrations (version, name, checksum) values ('20270102000100', '20270102000100_item_acquired_at.sql', 'cbd564b7ea715661b70865be448ea40c64245520e7150d927aa0085f066a9c98');

-- ===== 20270102000200_barista_test_play.sql =====
-- バリスタEveryday：テストプレイ（回数・経験値・チケット・記録に数えない）
alter table public.barista_plays add column is_test boolean not null default false;
insert into app_internal.migrations (version, name, checksum) values ('20270102000200', '20270102000200_barista_test_play.sql', '53ab352809b704f1f7b2dfcb6f421f61ce3031934eb0c73ca332c6a90f89b64a');

commit;
