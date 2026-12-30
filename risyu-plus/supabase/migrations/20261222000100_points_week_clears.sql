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
