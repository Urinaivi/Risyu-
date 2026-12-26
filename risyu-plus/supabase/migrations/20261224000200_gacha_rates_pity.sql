-- 天井（100回目）の確率も、管理画面で決められるようにする（SSR・SECRETなど）
alter table public.gacha_rates drop constraint gacha_rates_slot_check;
alter table public.gacha_rates add constraint gacha_rates_slot_check check (slot in ('normal', 'guaranteed', 'pity'));
