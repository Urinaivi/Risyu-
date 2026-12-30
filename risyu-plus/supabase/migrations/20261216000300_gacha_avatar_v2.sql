-- ガチャ（新しいアバター仕様）
-- ・キャンバス 143×146 のベースボディ。パーツは大きさの決まりなし（PNG・GIF）で、管理者が位置・大きさ・角度（座標）を決める
-- ・カテゴリに「眉」「オーラ」を追加し、「髪飾り」はアクセサリーにまとめる
-- ・コーデは何件でも保存でき、同じ名前は付けられない

-- パーツの位置（キャンバスの座標）。空なら、キャンバス全体に収まるように表示する
alter table public.gacha_parts
  add column px  integer,
  add column py  integer,
  add column pw  integer,
  add column ph  integer,
  add column prot integer,
  add constraint gacha_parts_place_all check ((px is null) = (py is null) and (px is null) = (pw is null) and (px is null) = (ph is null)),
  add constraint gacha_parts_place_range check (
    (px is null or (px between -2000 and 2000 and py between -2000 and 2000 and pw between 1 and 4000 and ph between 1 and 4000))
    and (prot is null or prot between -180 and 180));

-- 「髪飾り」→「アクセサリー」、カテゴリの種類を入れ替え
update public.gacha_parts set category = 'acc' where category = 'hair_acc';
alter table public.gacha_parts drop constraint gacha_parts_category_check;
alter table public.gacha_parts add constraint gacha_parts_category_check
  check (category in ('back_hair','front_hair','eyes','brow','mouth','cheek','top','bottom','onepiece','shoes','acc','aura'));

-- 画像：PNG・GIF・JPEG（パーツは大きいものも使える）
alter table public.gacha_images drop constraint gacha_images_mime_check;
alter table public.gacha_images add constraint gacha_images_mime_check check (mime in ('image/jpeg', 'image/png', 'image/gif'));
alter table public.gacha_images drop constraint gacha_images_data_check;
alter table public.gacha_images add constraint gacha_images_data_check check (char_length(data) between 100 and 3000000);

-- コーデ：件数の上限をなくす。同じ名前は登録できない
drop trigger gacha_outfits_limit on public.gacha_outfits;
drop function public.gacha_outfits_limit();
update public.gacha_outfits o set name = left(o.name, 16) || '(' || d.rn || ')'
  from (select id, row_number() over (partition by user_id, name order by created_at, id) as rn from public.gacha_outfits) d
 where o.id = d.id and d.rn > 1;
create unique index gacha_outfits_name_once on public.gacha_outfits (user_id, name);
