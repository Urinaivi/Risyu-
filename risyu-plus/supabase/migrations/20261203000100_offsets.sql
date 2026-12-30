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
