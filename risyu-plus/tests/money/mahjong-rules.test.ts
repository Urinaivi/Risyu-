import { describe, expect, it } from "vitest";
import { DEFAULT_MJ, checkConfig, countsOf, doraFrom, enabledKinds, evalWin, pointsOf, totalTiles, waitsOf, wallTiles, type MjConfig } from "@/lib/gacha/mahjong";

// 牌の書き方：m=萬子 p=筒子 s=索子 z=字牌（1東2南3西4北5白6發7中）
function T(s: string): number[] {
  const out: number[] = []; let nums: number[] = [];
  for (const ch of s) {
    if (/\d/.test(ch)) nums.push(Number(ch));
    else { const base = ch === "m" ? 0 : ch === "p" ? 9 : ch === "s" ? 18 : 27; for (const n of nums) out.push(base + n - 1); nums = []; }
  }
  return out;
}
const cfg: MjConfig = { ...DEFAULT_MJ, tiles: { ...DEFAULT_MJ.tiles, man: "all" } };
const win = (hand: string, w: string, o: Partial<{ tsumo: boolean; riichi: boolean; ippatsu: boolean; seat: number; dora: number; last: boolean; c: MjConfig }> = {}) => {
  const tiles = T(hand), wk = T(w)[0];
  return evalWin({ counts: countsOf(tiles), win: wk, tsumo: o.tsumo ?? false, riichi: o.riichi ?? false, ippatsu: o.ippatsu ?? false, seat: o.seat ?? 28, round: 27, last: o.last ?? false, dora: o.dora ?? 0, cfg: o.c ?? cfg });
};
const names = (r: ReturnType<typeof win>) => r!.yaku.map((y) => y.name);

describe("ふたり麻雀：あがり・役・点数", () => {
  it("平和（リャンメン）・立直・ツモ。20符", () => {
    const r = win("123m456p789s23p55s1p", "1p", { riichi: true, tsumo: true })!;
    expect(names(r)).toEqual(expect.arrayContaining(["立直", "門前清自摸和", "平和"]));
    expect(r.fu).toBe(20);
  });
  it("役がなければあがれない（ドラだけでは不可）", () => {
    expect(win("123m456p789s234m55p", "3m", { dora: 3 })).toBeNull();
  });
  it("断幺九", () => {
    const r = win("234m567p234s66s888m", "8m")!;
    expect(names(r)).toContain("断幺九");
  });
  it("七対子は25符2飜・字牌だけの七対子は字一色（役満）", () => {
    const r = win("1122m3344p5566s77z", "7z")!;
    expect(names(r)).toContain("七対子"); expect(r.fu).toBe(25);
    expect(win("11223344556677z", "7z")!.yakuman).toBeGreaterThan(0);
  });
  it("国士無双は役満。設定で役満をOFFにすると、あがれない", () => {
    expect(win("119m19p19s1234567z", "1m")!.yakuman).toBe(1);
    expect(win("119m19p19s1234567z", "1m", { c: { ...cfg, yakumanOn: false } })).toBeNull();
    expect(win("119m19p19s1234567z", "1m", { c: { ...cfg, yaku: { ...cfg.yaku, kokushi: false } } })).toBeNull();
  });
  it("役のON/OFF：断幺九をOFFにすると役なし", () => {
    expect(win("234m567p234s66s888m", "8m", { c: { ...cfg, yaku: { ...cfg.yaku, tanyao: false } } })).toBeNull();
  });
  it("役牌・清一色・一気通貫", () => {
    expect(names(win("111222345678m99m", "9m")!)).toContain("清一色");
    expect(names(win("123456789m234p55s", "5s")!)).toContain("一気通貫");
    expect(names(win("555z234m567p234s88s", "8s")!)).toContain("役牌（白・發・中・自風・場風）");
  });
  it("点数：満貫(子)ロン8000／親は12000、役満は子32000、切り上げ満貫", () => {
    const m = (han: number, fu: number, y = 0) => ({ yaku: [], han, fu, yakuman: y, dora: 0 });
    expect(pointsOf(m(5, 30), false, cfg).total).toBe(8000);
    expect(pointsOf(m(5, 30), true, cfg).total).toBe(12000);
    expect(pointsOf(m(13, 0, 1), false, cfg).total).toBe(32000);
    expect(pointsOf(m(1, 30), false, cfg).total).toBe(1000);
    expect(pointsOf(m(4, 30), false, cfg).total).toBe(8000);
    expect(pointsOf(m(4, 30), false, { ...cfg, kiriage: false }).total).toBe(7700);
  });
  it("待ち：テンパイの手牌の待ちを返す", () => {
    expect(waitsOf(T("123m456p789s23p55s"), 13, enabledKinds(cfg)).sort((a, b) => a - b)).toEqual([9, 12, 15]);
  });
});

describe("ふたり麻雀：設定（牌の数・種類）", () => {
  it("初期設定は、萬子が1・9だけの二人打ち", () => {
    const c = DEFAULT_MJ;
    expect(enabledKinds(c)).toHaveLength(2 + 9 + 9 + 7);
    expect(totalTiles(c)).toBe(27 * 4);
    expect(wallTiles(c)).toHaveLength(27 * 4);
    expect(wallTiles(c).filter((t) => t >= 34)).toHaveLength(2);
    expect(checkConfig(c)).toBeNull();
  });
  it("牌の種類・枚数をへらしすぎると、遊べない設定としてはじく", () => {
    expect(checkConfig({ ...DEFAULT_MJ, tiles: { ...DEFAULT_MJ.tiles, man: "none", pin: false, honors: false } })).toMatch(/牌が足りません/);
    expect(checkConfig({ ...DEFAULT_MJ, tiles: { ...DEFAULT_MJ.tiles, copies: 1 } })).toMatch(/牌が足りません/);
  });
  it("ドラ表示牌の次の牌は、つかっている牌のなかでぐるっとまわる", () => {
    const k = enabledKinds(DEFAULT_MJ);
    expect(doraFrom(0, k)).toBe(8); expect(doraFrom(8, k)).toBe(0);
    expect(doraFrom(17, k)).toBe(9); expect(doraFrom(30, k)).toBe(27); expect(doraFrom(33, k)).toBe(31);
  });
});
