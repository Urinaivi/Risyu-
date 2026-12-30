import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import manifest from "@/app/manifest";

describe("PWA", () => {
  const sw = readFileSync("public/sw.js", "utf8");
  it("Service Worker は API を横取りせず、保存もしない", () => {
    expect(sw).toMatch(/pathname\.startsWith\("\/api\/"\)\) return/);
    // 保存（put / addAll）の対象は、静的ファイルとオフライン案内だけ
    expect(sw).toMatch(/PRECACHE = \["\/offline\.html"/);
    const putIdx = sw.indexOf("c.put(req");
    const guard = sw.lastIndexOf('startsWith("/_next/static/")', putIdx);
    expect(guard).toBeGreaterThan(-1);
    expect(sw).not.toMatch(/cache\.put|\.add\(/);
  });
  it("画面の移動は保存せず、通信できないときだけオフライン案内を出す", () => {
    expect(sw).toMatch(/req\.mode === "navigate"/);
    expect(sw).toMatch(/fetch\(req\)\.catch\(\(\) => caches\.match\("\/offline\.html"\)\)/);
  });
  it("POST などの変更系リクエストには関与しない", () => {
    expect(sw).toMatch(/req\.method !== "GET"\) return/);
  });
  it("オフライン案内ページに個人データや外部通信がない", () => {
    const html = readFileSync("public/offline.html", "utf8");
    expect(html).not.toMatch(/fetch\(|XMLHttpRequest|src="http|href="http|<script/);
  });
  it("manifest とアイコン", () => {
    const m = manifest();
    expect(m).toMatchObject({ display: "standalone", start_url: "/home", scope: "/", lang: "ja" });
    const sizes = (m.icons ?? []).map((i) => i.sizes);
    expect(sizes).toContain("192x192");
    expect(sizes).toContain("512x512");
    expect((m.icons ?? []).some((i) => i.purpose === "maskable")).toBe(true);
    for (const i of m.icons ?? []) expect(existsSync("public" + i.src), i.src).toBe(true);
    expect(existsSync("public/icons/apple-touch-icon.png")).toBe(true);
  });
  it("sw.js は保存させない設定になっている", () => {
    expect(readFileSync("next.config.ts", "utf8")).toMatch(/source: "\/sw\.js"[\s\S]*no-store/);
  });
});
