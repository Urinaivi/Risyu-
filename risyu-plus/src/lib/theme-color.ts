// テーマカラー：好きな色を1つ選ぶと、画面全体の色（背景・文字・ボタンなど）を作る。
// どんな色を選んでも、文字が読める明るさの差（コントラスト比）を保つように調整する。
export const DEFAULT_COLOR = "#f08fae";

export const PRESET_COLORS: { name: string; color: string }[] = [
  { name: "さくら", color: "#f08fae" },
  { name: "コーラル", color: "#f4846f" },
  { name: "みかん", color: "#f2a04a" },
  { name: "レモン", color: "#e3bd3a" },
  { name: "ミント", color: "#4fc49a" },
  { name: "そらいろ", color: "#5aa9ee" },
  { name: "ラベンダー", color: "#9d86ee" },
  { name: "ぶどう", color: "#c678e0" },
  { name: "ココア", color: "#a67c63" },
];

export type Mode = "light" | "dark";
export type Palette = Record<"bg" | "surface" | "border" | "text" | "muted" | "primary" | "primaryText" | "accent" | "accentStrong" | "accentSoft" | "danger" | "ok" | "field", string>;

export function isHexColor(v: unknown): v is string {
  return typeof v === "string" && /^#[0-9a-f]{6}$/.test(v);
}

type Hsl = { h: number; s: number; l: number };

function hexToHsl(hex: string): Hsl {
  const r = parseInt(hex.slice(1, 3), 16) / 255, g = parseInt(hex.slice(3, 5), 16) / 255, b = parseInt(hex.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  const l = (max + min) / 2;
  let h = 0, s = 0;
  if (d > 0) {
    s = d / (1 - Math.abs(2 * l - 1));
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s, l };
}

function hslToHex({ h, s, l }: Hsl): string {
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  const to = (v: number) => Math.round((v + m) * 255).toString(16).padStart(2, "0");
  return `#${to(r)}${to(g)}${to(b)}`;
}

function luminance(hex: string): number {
  const ch = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}

export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/** 背景 bg の上で、比 min 以上になるまで、明るさ l を dir の向きに動かす */
function ensure(base: Hsl, against: string[], min: number, dir: 1 | -1): string {
  let c = { ...base };
  for (let i = 0; i < 100; i++) {
    const hex = hslToHex(c);
    if (against.every((a) => contrast(hex, a) >= min)) return hex;
    c = { ...c, l: Math.min(1, Math.max(0, c.l + dir * 0.01)) };
  }
  return hslToHex(c);
}

export function paletteFor(color: string | null | undefined, mode: Mode): Palette {
  const base = hexToHsl(isHexColor(color) ? color : DEFAULT_COLOR);
  const h = base.h;
  const s = Math.min(0.85, Math.max(0.4, base.s)); // 無彩色に近い色でも、色味が出るように
  const hsl = (sat: number, l: number): string => hslToHex({ h, s: sat, l });
  if (mode === "light") {
    const bg = hsl(0.75, 0.968), surface = hsl(0.6, 0.995), accentSoft = hsl(0.85, 0.935);
    return {
      bg, surface, accentSoft,
      border: hsl(0.5, 0.89),
      text: ensure({ h, s: 0.3, l: 0.2 }, [bg, surface, accentSoft], 8, -1),
      muted: ensure({ h, s: 0.14, l: 0.42 }, [bg, surface, accentSoft], 4.8, -1),
      primary: ensure({ h, s: Math.min(s, 0.62), l: Math.min(0.62, base.l) }, ["#ffffff"], 4.6, -1),
      primaryText: "#ffffff",
      accent: hslToHex({ h, s, l: Math.min(0.78, Math.max(0.6, base.l)) }),
      accentStrong: ensure({ h, s, l: 0.45 }, [surface, accentSoft], 4.6, -1),
      danger: ensure({ h: 355, s: 0.6, l: 0.42 }, [bg, surface, accentSoft], 4.8, -1),
      ok: ensure({ h: 130, s: 0.3, l: 0.34 }, [bg, surface], 4.8, -1),
      field: "#ffffff",
    };
  }
  const bg = hsl(0.22, 0.11), surface = hsl(0.2, 0.16), accentSoft = hsl(0.25, 0.23);
  const primary = ensure({ h, s: Math.min(s, 0.75), l: 0.72 }, [bg, surface], 7, 1);
  const primaryText = hsl(0.3, 0.1);
  return {
    bg, surface, accentSoft,
    border: hsl(0.16, 0.27),
    text: ensure({ h, s: 0.3, l: 0.94 }, [bg, surface, accentSoft], 8, 1),
    muted: ensure({ h, s: 0.14, l: 0.68 }, [bg, surface, accentSoft], 4.8, 1),
    primary,
    primaryText: contrast(primaryText, primary) >= 4.6 ? primaryText : "#000000",
    accent: hslToHex({ h, s: Math.min(s, 0.7), l: 0.6 }),
    accentStrong: ensure({ h, s: Math.min(s, 0.8), l: 0.78 }, [surface, accentSoft], 4.6, 1),
    danger: ensure({ h: 0, s: 0.75, l: 0.72 }, [bg, surface, accentSoft], 4.8, 1),
    ok: ensure({ h: 120, s: 0.3, l: 0.68 }, [bg, surface], 4.8, 1),
    field: hsl(0.22, 0.085),
  };
}

const VAR_NAMES: Record<keyof Palette, string> = {
  bg: "--bg", surface: "--surface", border: "--border", text: "--text", muted: "--muted", primary: "--primary",
  primaryText: "--primary-text", accent: "--accent", accentStrong: "--accent-strong", accentSoft: "--accent-soft",
  danger: "--danger", ok: "--ok", field: "--field",
};

/** React の style に渡せる、CSS変数の一覧 */
export function paletteStyle(p: Palette): Record<string, string> {
  return Object.fromEntries((Object.keys(VAR_NAMES) as (keyof Palette)[]).map((k) => [VAR_NAMES[k], p[k]]));
}

/** globals.css の :root に書く文（標準色・ライト） */
export function paletteCss(p: Palette): string {
  return (Object.keys(VAR_NAMES) as (keyof Palette)[]).map((k) => `  ${VAR_NAMES[k]}: ${p[k]};`).join("\n");
}
