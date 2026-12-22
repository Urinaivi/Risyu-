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
