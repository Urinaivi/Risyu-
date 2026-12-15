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
