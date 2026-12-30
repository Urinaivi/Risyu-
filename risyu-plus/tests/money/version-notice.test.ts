import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { APP_VERSION, RELEASES } from "@/lib/version";
import { setPushSender, type PushMessage, type Sub } from "@/server/push/service";
import { announceVersionIfNew, resetVersionCheck } from "@/server/version";
import { bootstrap, type Harness } from "./harness";

let h: Harness;
const sent: { sub: Sub; msg: PushMessage }[] = [];
beforeAll(async () => {
  h = await bootstrap();
  setPushSender(async (sub, msg) => { sent.push({ sub, msg }); return "ok"; });
});
afterAll(async () => { setPushSender(null); await h.close(); });

describe("新しいバージョンのお知らせ", () => {
  it("お知らせ文はバージョンの先頭と一致する", () => {
    expect(RELEASES[0].version).toBe(APP_VERSION);
    expect(RELEASES[0].notes.length).toBeGreaterThan(0);
  });
  it("はじめては通知しない。バージョンが変わると、みんなに1回だけ通知（設定に関係なく）。開くと詳細ページ", async () => {
    for (const [u, ep] of [["me", "a"], ["partner", "b"]] as const)
      expect((await h.call(h[u], "POST", "/api/push/subscribe", { endpoint: `https://web.push.apple.com/${ep}`, keys: { p256dh: "BPk-abc_123", auth: "au-th_1" } })).status).toBeLessThan(300);
    await h.q(`delete from public.points_meta where key='app_version'`);
    resetVersionCheck(); await announceVersionIfNew();
    expect(sent).toHaveLength(0);
    expect((await h.q(`select value from public.points_meta where key='app_version'`))[0].value).toBe(APP_VERSION);
    await h.q(`update public.points_meta set value='0.0.1' where key='app_version'`);
    await h.q(`insert into public.user_settings (user_id, notify_login) values ($1,false) on conflict (user_id) do update set notify_login=false`, [h.me.id]);
    resetVersionCheck(); await Promise.all([announceVersionIfNew(), announceVersionIfNew()]);
    expect(sent).toHaveLength(2);
    expect(sent[0].msg.url).toBe("/whats-new");
    expect(sent[0].msg.body).toContain("新しいバージョンになりました");
    sent.length = 0;
    resetVersionCheck(); await announceVersionIfNew();
    expect(sent).toHaveLength(0);
  });
});
