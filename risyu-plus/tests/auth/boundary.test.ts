import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

describe("ブラウザ側のコードにサーバー専用のものを混ぜない", () => {
  const clientFiles = walk("src").filter((f) => /\.(tsx?|jsx?)$/.test(f) && readFileSync(f, "utf8").trimStart().startsWith('"use client"'));
  it("クライアント用ファイルが存在する", () => expect(clientFiles.length).toBeGreaterThan(3));
  it("クライアント用ファイルは src/server や pg / 秘密の環境変数を読み込まない", () => {
    for (const f of clientFiles) {
      const text = readFileSync(f, "utf8");
      expect(text, f).not.toMatch(/@\/server|\.\.\/server|from "pg"|hash-wasm|process\.env/);
    }
  });
  it("localStorage / sessionStorage に重要なデータを保存していない", () => {
    for (const f of walk("src").filter((x) => /\.(tsx?)$/.test(x))) {
      expect(readFileSync(f, "utf8"), f).not.toMatch(/localStorage|sessionStorage/);
    }
  });
});
