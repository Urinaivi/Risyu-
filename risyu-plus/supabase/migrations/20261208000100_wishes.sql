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
