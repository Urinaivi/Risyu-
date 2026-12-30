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
