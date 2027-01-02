-- 「新しく手に入れたアイテム」に赤丸を出すため、はじめて手に入れた日時を残す（既存の行は、この更新をした日時になる）
alter table public.gacha_items add column acquired_at timestamptz not null default now();
