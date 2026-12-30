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
