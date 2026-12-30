-- 基盤：すべてのテーブルで共通に使う、更新日時の自動更新。
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := pg_catalog.now();
  return new;
end;
$$;

comment on function public.set_updated_at() is
  '更新のたびに updated_at を現在時刻にするトリガー関数';
