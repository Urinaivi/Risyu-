import { APP_VERSION } from "@/lib/version";
import { query } from "./db";
import { notifyUsers } from "./push/service";

let checked = false;
/** テスト用：確認済みの印を消す */
export function resetVersionCheck(): void { checked = false; }

/** 新しいバージョンのアプリが最初に開かれたとき、みんなに「新しいバージョンになりました！」と通知する（1つのバージョンにつき1回だけ） */
export async function announceVersionIfNew(): Promise<void> {
  if (checked) return;
  try {
    const r = await query<{ value: string }>(`select value from public.points_meta where key = 'app_version'`);
    if (r.length === 0) {
      // はじめて動かしたときは、通知しない（印だけ付ける）
      await query(`insert into public.points_meta (key, value) values ('app_version', $1) on conflict do nothing`, [APP_VERSION]);
    } else if (r[0].value !== APP_VERSION) {
      // 同時に開かれても、1回だけ通知するために、古い値のときだけ書き換える
      const upd = await query(`update public.points_meta set value = $1 where key = 'app_version' and value = $2 returning key`, [APP_VERSION, r[0].value]);
      if (upd.length > 0) {
        const users = await query<{ id: string }>(`select id from public.users`);
        await notifyUsers(users.map((u) => u.id), "update", { title: "Risyu+", body: `新しいバージョンになりました！（${APP_VERSION}）タップして、新しくなったところを見る`, url: "/whats-new", tag: "version" });
      }
    }
    checked = true;
  } catch { /* お知らせの失敗で、画面は止めない */ }
}
