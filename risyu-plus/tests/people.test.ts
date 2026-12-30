import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getPeople } from "@/server/me/service";
import { bootstrap, type Harness } from "./money/harness";

describe("アイコン画像と、二人の情報", () => {
  let h: Harness;
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(300, 7)]);
  beforeAll(async () => { h = await bootstrap(); }, 60_000);
  afterAll(async () => { await h.close(); });

  it("アイコンがない人は画像なし（avatarV が null）。画像のURLは404", async () => {
    const people = await getPeople();
    expect(people.map((p) => p.nickname)).toEqual(["りな", "かれ"]);
    expect(people.every((p) => p.avatarV === null)).toBe(true);
    expect((await h.call(h.me, "GET", `/api/users/${h.me.id}/avatar`)).status).toBe(404);
  });
  it("アイコンを設定すると、二人ともその画像を見られる（長くキャッシュしてよい形で配る）", async () => {
    await h.call(h.me, "PATCH", "/api/me/profile", { avatar: "data:image/jpeg;base64," + jpeg.toString("base64") });
    for (const viewer of [h.me, h.partner]) {
      const r = await h.call(viewer, "GET", `/api/users/${h.me.id}/avatar`);
      expect(r.status).toBe(200);
      expect(r.headers.get("content-type")).toBe("image/jpeg");
      expect(r.headers.get("cache-control")).toContain("immutable");
      expect(r.headers.get("x-content-type-options")).toBe("nosniff");
      expect(r.raw.equals(jpeg)).toBe(true);
    }
    const v1 = (await getPeople()).find((p) => p.id === h.me.id)!.avatarV;
    expect(v1).toMatch(/^\d+$/);
    // 画像を変えると、版が変わる（古いキャッシュを使わない）
    await new Promise((r) => setTimeout(r, 15));
    await h.call(h.me, "PATCH", "/api/me/profile", { avatar: "data:image/jpeg;base64," + Buffer.concat([jpeg, Buffer.from([1])]).toString("base64") });
    expect((await getPeople()).find((p) => p.id === h.me.id)!.avatarV).not.toBe(v1);
  });
  it("ログインしていない人には配らない。おかしなIDは見つからない扱い", async () => {
    expect((await h.call(h.me, "GET", `/api/users/${h.me.id}/avatar`, undefined, { noCookie: true })).status).toBe(401);
    for (const id of ["../etc/passwd", "x", "00000000-0000-4000-8000-000000000000", "'; drop table users; --"])
      expect((await h.call(h.me, "GET", `/api/users/${encodeURIComponent(id)}/avatar`)).status, id).toBe(404);
    expect((await h.call(h.partner, "GET", `/api/users/${h.partner.id}/avatar`)).status).toBe(404); // 画像なし
  });
  it("二人の情報に、パスワードなどは含まれない", async () => {
    const json = JSON.stringify(await getPeople());
    for (const s of ["password", "argon2", "hash", "avatar\":"]) expect(json).not.toContain(s);
  });
});
