-- ガチャ⑦：売却価格を管理画面で変えられるようにする／オーラの「単独だけ」設定
alter table public.gacha_settings
  add column sale_prices jsonb not null default '{"N":5,"R":10,"SR":20,"SSR":50,"SECRET":100}'::jsonb;
alter table public.gacha_settings
  add constraint gacha_settings_sale_prices_ok check (
    jsonb_typeof(sale_prices) = 'object'
    and sale_prices ?& array['N','R','SR','SSR','SECRET']
    and (sale_prices->>'N')::int between 0 and 100000
    and (sale_prices->>'R')::int between 0 and 100000
    and (sale_prices->>'SR')::int between 0 and 100000
    and (sale_prices->>'SSR')::int between 0 and 100000
    and (sale_prices->>'SECRET')::int between 0 and 100000);

-- オーラのうち「これを着るとほかのオーラは外れる」ものの印
alter table public.gacha_parts add column aura_solo boolean not null default false;
