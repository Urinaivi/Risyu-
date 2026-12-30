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

describe("入れ子の label を避ける（ラジオボタンの選択が別の選択肢に飛ぶ不具合の再発防止）", () => {
  it("選択肢を並べる SidePicker は、必ず <Field group> の中に置く", () => {
    const text = readFileSync("src/components/money/entry-forms.tsx", "utf8");
    const chunks = text.split("<Field").slice(1);
    const withPicker = chunks.filter((c) => c.includes("<SidePicker"));
    expect(withPicker.length).toBeGreaterThanOrEqual(4);
    for (const c of withPicker) expect(c.startsWith(" group"), c.slice(0, 60)).toBe(true);
  });
});
