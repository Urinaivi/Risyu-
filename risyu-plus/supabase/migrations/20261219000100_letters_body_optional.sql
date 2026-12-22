-- お便りの本文を任意にする（空でも送れる）
alter table public.letters drop constraint if exists letters_body_check;
alter table public.letters add constraint letters_body_check check (char_length(btrim(body)) <= 1000);
