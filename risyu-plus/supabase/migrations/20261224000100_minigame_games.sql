-- ミニゲームを3種類にする（ほしキャッチ・おぼえてタップ・ぴったりストップ）
alter table public.gacha_minigame_plays add column game text not null default 'catch' check (game in ('catch', 'memory', 'timing'));
drop index if exists public.gacha_minigame_plays_user_day;
create index gacha_minigame_plays_user_day on public.gacha_minigame_plays (user_id, day, game);
