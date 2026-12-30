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
