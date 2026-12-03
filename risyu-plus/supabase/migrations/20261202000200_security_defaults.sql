-- セキュリティの既定値：ブラウザ向けの権限（anon / authenticated）には何も渡さない。
-- Supabase にはこの2つの役割があり、公開用のキーで接続したときに使われる。
-- このアプリのDBアクセスはサーバー経由だけなので、将来作るテーブルや関数も含めて権限を外す。
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    alter default privileges in schema public revoke all on tables from anon;
    alter default privileges in schema public revoke all on sequences from anon;
    alter default privileges in schema public revoke execute on functions from anon;
    revoke all on all tables in schema public from anon;
    revoke all on all functions in schema public from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    alter default privileges in schema public revoke all on tables from authenticated;
    alter default privileges in schema public revoke all on sequences from authenticated;
    alter default privileges in schema public revoke execute on functions from authenticated;
    revoke all on all tables in schema public from authenticated;
    revoke all on all functions in schema public from authenticated;
  end if;
end
$$;
