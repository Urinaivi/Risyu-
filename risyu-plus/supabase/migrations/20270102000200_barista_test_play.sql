-- バリスタEveryday：テストプレイ（回数・経験値・チケット・記録に数えない）
alter table public.barista_plays add column is_test boolean not null default false;
