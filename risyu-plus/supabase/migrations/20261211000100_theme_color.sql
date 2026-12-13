-- テーマカラー：自分の画面の色を、好きな色にできる（#rrggbb。未設定ならアプリの標準色）
alter table public.user_settings
  add column theme_color text
  constraint user_settings_theme_color_check check (theme_color is null or theme_color ~ '^#[0-9a-f]{6}$');
