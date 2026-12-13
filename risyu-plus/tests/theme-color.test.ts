import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEFAULT_COLOR, PRESET_COLORS, contrast, isHexColor, paletteCss, paletteFor, paletteStyle, type Mode } from "@/lib/theme-color";

describe("テーマカラー", () => {
  it("globals.css の標準色は、標準色から作った色と同じ（ずれたらここで気づく）", () => {
    const css = readFileSync("src/app/globals.css", "utf8");
    expect(css).toContain(paletteCss(paletteFor(null, "light")));
    expect(css).toContain(paletteCss(paletteFor(null, "dark")));
    expect(paletteFor(DEFAULT_COLOR, "light")).toEqual(paletteFor(null, "light"));
  });

  // どんな色を選んでも、文字が読める
  const colors = [...PRESET_COLORS.map((c) => c.color), "#000000", "#ffffff", "#808080", "#ff0000", "#00ff00", "#0000ff", "#ffff00", "#00ffff", "#ff00ff", "#fff200", "#101010", "#fafafa"];
  for (let h = 0; h < 360; h += 15) {
    const k = (n: number) => Math.round(n).toString(16).padStart(2, "0");
    const a = h / 60, x = 1 - Math.abs((a % 2) - 1);
    const [r, g, b] = a < 1 ? [1, x, 0] : a < 2 ? [x, 1, 0] : a < 3 ? [0, 1, x] : a < 4 ? [0, x, 1] : a < 5 ? [x, 0, 1] : [1, 0, x];
    colors.push(`#${k(r * 255)}${k(g * 255)}${k(b * 255)}`);
  }
  for (const mode of ["light", "dark"] as Mode[]) {
    it(`${mode}：${colors.length}色すべてで、文字とボタンの文字が読める（コントラスト比）`, () => {
      const bad: string[] = [];
      for (const c of colors) {
        const p = paletteFor(c, mode);
        const check = (name: string, fg: string, bg: string, min: number) => { if (contrast(fg, bg) < min) bad.push(`${c} ${name} ${contrast(fg, bg).toFixed(2)}`); };
        for (const bg of [p.bg, p.surface, p.accentSoft]) {
          check("text", p.text, bg, 7);
          check("muted", p.muted, bg, 4.5);
          check("danger", p.danger, bg, 4.5);
        }
        for (const bg of [p.bg, p.surface]) check("ok", p.ok, bg, 4.5);
        check("primaryText/primary", p.primaryText, p.primary, 4.5);
        check("accentStrong/surface", p.accentStrong, p.surface, 4.5);
        check("text/field", p.text, p.field, 7);
        if (mode === "dark") check("primary/bg", p.primary, p.bg, 4.5);
      }
      expect(bad).toEqual([]);
    });
  }

  it("不正な値は標準色になる。CSS変数の名前が揃っている", () => {
    expect(isHexColor("#a1b2c3")).toBe(true);
    for (const v of ["#A1B2C3", "red", "#fff", "#12345g", "", null, 5, "javascript:alert(1)", "#a1b2c3;x"]) expect(isHexColor(v), String(v)).toBe(false);
    expect(paletteFor("red", "light")).toEqual(paletteFor(null, "light"));
    expect(Object.keys(paletteStyle(paletteFor(null, "light"))).sort()).toEqual(
      ["--accent", "--accent-soft", "--accent-strong", "--bg", "--border", "--danger", "--field", "--muted", "--ok", "--primary", "--primary-text", "--surface", "--text"].sort());
  });
  it("選んだ色が、色相として反映される（別の色なら別のパレット）", () => {
    expect(paletteFor("#5aa9ee", "light").bg).not.toBe(paletteFor("#f08fae", "light").bg);
  });
});
