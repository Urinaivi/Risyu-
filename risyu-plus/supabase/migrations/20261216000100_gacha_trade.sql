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
