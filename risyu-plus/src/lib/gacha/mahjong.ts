// ふたり麻雀：ルール・あがり判定・役・点数（画面とサーバーで共通）
// 二人打ち。鳴き（ポン・チー・カン）なしの、門前だけのルール。牌の種類・枚数などは、管理画面で変えられる。

// ---- 牌 ----
// 牌の種類(kind)：0〜8 萬子 / 9〜17 筒子 / 18〜26 索子 / 27〜33 字牌（東南西北 白發中）。赤ドラは kind + 34
export type Tile = number;
export const KINDS = 34;
export const kindOf = (t: Tile) => t % KINDS;
export const isRed = (t: Tile) => t >= KINDS;
export const suitOf = (k: number) => (k < 27 ? Math.floor(k / 9) : 3);
export const numOf = (k: number) => (k < 27 ? (k % 9) + 1 : 0);
export const isHonor = (k: number) => k >= 27;
export const isTerminal = (k: number) => k < 27 && (k % 9 === 0 || k % 9 === 8);
export const isYaochu = (k: number) => isHonor(k) || isTerminal(k);
const HONOR_NAME = ["東", "南", "西", "北", "白", "發", "中"];
const SUIT_CH = ["萬", "筒", "索"];
export const tileName = (k: number) => (k < 27 ? `${numOf(k)}${SUIT_CH[suitOf(k)]}` : HONOR_NAME[k - 27]);

// ---- 役 ----
export type YakuDef = { id: string; name: string; han: number; yakuman?: boolean };
export const YAKU: YakuDef[] = [
  { id: "riichi", name: "立直", han: 1 }, { id: "ippatsu", name: "一発", han: 1 }, { id: "tsumo", name: "門前清自摸和", han: 1 },
  { id: "pinfu", name: "平和", han: 1 }, { id: "tanyao", name: "断幺九", han: 1 }, { id: "iipeikou", name: "一盃口", han: 1 },
  { id: "yakuhai", name: "役牌（白・發・中・自風・場風）", han: 1 }, { id: "haitei", name: "海底摸月・河底撈魚", han: 1 },
  { id: "chiitoi", name: "七対子", han: 2 }, { id: "sanshoku", name: "三色同順", han: 2 }, { id: "ittsu", name: "一気通貫", han: 2 },
  { id: "toitoi", name: "対々和", han: 2 }, { id: "sanankou", name: "三暗刻", han: 2 }, { id: "honroutou", name: "混老頭", han: 2 },
  { id: "shousangen", name: "小三元", han: 2 }, { id: "chanta", name: "混全帯幺九", han: 2 },
  { id: "honitsu", name: "混一色", han: 3 }, { id: "junchan", name: "純全帯幺九", han: 3 }, { id: "ryanpeikou", name: "二盃口", han: 3 },
  { id: "chinitsu", name: "清一色", han: 6 },
  { id: "kokushi", name: "国士無双", han: 13, yakuman: true }, { id: "suuankou", name: "四暗刻", han: 13, yakuman: true },
  { id: "daisangen", name: "大三元", han: 13, yakuman: true }, { id: "tsuuiisou", name: "字一色", han: 13, yakuman: true },
  { id: "chinroutou", name: "清老頭", han: 13, yakuman: true }, { id: "ryuuiisou", name: "緑一色", han: 13, yakuman: true },
  { id: "shousuushii", name: "小四喜", han: 13, yakuman: true }, { id: "daisuushii", name: "大四喜", han: 13, yakuman: true },
];
export const YAKU_IDS = YAKU.map((y) => y.id);

// ---- 設定（管理画面で変える） ----
export type MjConfig = {
  maxGames: number;            // 1日に遊べる対戦の数（ひとりあたり）
  playTickets: number;         // 1対戦あそんだら、ふたりにもらえるチケット
  winTickets: number;          // 勝った人への、勝ちボーナス
  hands: number;               // 1対戦の局数（連荘もかぞえる）
  startPoints: number;         // 持ち点
  handSize: 7 | 10 | 13;       // 配牌の枚数
  renchan: boolean;            // 親があがったら親をつづける
  riichiStick: number;         // リーチ棒の点数
  tenpaiPay: number;           // 流局のとき、ノーテンの人がテンパイの人にはらう点
  tobi: boolean;               // 持ち点がマイナスになったら終了
  kiriage: boolean;            // 切り上げ満貫
  yakumanOn: boolean;          // 役満・数え役満
  deadWall: number;            // 王牌の枚数
  tiles: { man: "none" | "19" | "all"; pin: boolean; sou: boolean; honors: boolean; copies: number; redMan: number; redPin: number; redSou: number };
  dora: boolean; uraDora: boolean; redDora: boolean;
  yaku: Record<string, boolean>;
};
export const DEFAULT_MJ: MjConfig = {
  maxGames: 3, playTickets: 3, winTickets: 10, hands: 4, startPoints: 25000, handSize: 13, renchan: true, riichiStick: 1000, tenpaiPay: 1000,
  tobi: true, kiriage: true, yakumanOn: true, deadWall: 14,
  tiles: { man: "19", pin: true, sou: true, honors: true, copies: 4, redMan: 0, redPin: 1, redSou: 1 },
  dora: true, uraDora: true, redDora: true, yaku: Object.fromEntries(YAKU_IDS.map((i) => [i, true])),
};
/** つかう牌の種類 */
export function enabledKinds(c: MjConfig): number[] {
  const out: number[] = [];
  for (let k = 0; k < KINDS; k++) {
    const s = suitOf(k);
    if (s === 0 && (c.tiles.man === "none" || (c.tiles.man === "19" && !isTerminal(k)))) continue;
    if (s === 1 && !c.tiles.pin) continue;
    if (s === 2 && !c.tiles.sou) continue;
    if (s === 3 && !c.tiles.honors) continue;
    out.push(k);
  }
  return out;
}
export function wallTiles(c: MjConfig): Tile[] {
  const out: Tile[] = [];
  const red: Record<number, number> = c.redDora ? { 4: c.tiles.redMan, 13: c.tiles.redPin, 22: c.tiles.redSou } : {};
  for (const k of enabledKinds(c)) { const r = Math.min(red[k] ?? 0, c.tiles.copies); for (let i = 0; i < c.tiles.copies; i++) out.push(i < r ? k + KINDS : k); }
  return out;
}
export const totalTiles = (c: MjConfig) => enabledKinds(c).length * c.tiles.copies;
/** 設定が遊べるものか。だめなら、理由を返す */
export function checkConfig(c: MjConfig): string | null {
  const total = totalTiles(c);
  const need = c.handSize * 2 + c.deadWall + 16;
  if (total < need) return `牌が足りません（${total}枚）。配牌と王牌をのぞいて、すくなくとも16枚はヤマに残るようにしてください（今の設定では ${need} 枚以上が必要）`;
  return null;
}

// ---- あがりの形 ----
export type Meld = { t: "seq" | "tri"; k: number };
function melds(c: number[], left: number, cur: Meld[], out: Meld[][]) {
  if (left === 0) { if (c.every((x) => x === 0)) out.push([...cur]); return; }
  let k = 0; while (k < KINDS && c[k] === 0) k++;
  if (k >= KINDS) return;
  if (c[k] >= 3) { c[k] -= 3; cur.push({ t: "tri", k }); melds(c, left - 1, cur, out); cur.pop(); c[k] += 3; }
  if (k < 27 && k % 9 <= 6 && c[k + 1] > 0 && c[k + 2] > 0) { c[k]--; c[k + 1]--; c[k + 2]--; cur.push({ t: "seq", k }); melds(c, left - 1, cur, out); cur.pop(); c[k]++; c[k + 1]++; c[k + 2]++; }
}
export function decompose(c: number[], sets: number): { pair: number; melds: Meld[] }[] {
  const out: { pair: number; melds: Meld[] }[] = [];
  for (let p = 0; p < KINDS; p++) if (c[p] >= 2) { c[p] -= 2; const res: Meld[][] = []; melds(c, sets, [], res); c[p] += 2; for (const m of res) out.push({ pair: p, melds: m }); }
  return out;
}
export const countsOf = (tiles: Tile[]) => { const c = new Array(KINDS).fill(0); for (const t of tiles) c[kindOf(t)]++; return c; };
const KOKUSHI = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];
const isChiitoi = (c: number[]) => c.filter((x) => x === 2).length === 7 && c.every((x) => x === 0 || x === 2);
const isKokushi = (c: number[]) => KOKUSHI.every((k) => c[k] >= 1) && KOKUSHI.some((k) => c[k] === 2) && c.reduce((a, b) => a + b, 0) === 14;
/** 手牌がそろった形か（役は見ない）。handSize は「あがる前の枚数」 */
export function isAgariShape(c: number[], handSize: number): boolean {
  const sets = (handSize - 1) / 3;
  if (handSize === 13 && (isChiitoi(c) || isKokushi(c))) return true;
  return decompose(c, sets).length > 0;
}
/** あと1枚であがれる牌（待ち）。使える種類だけを調べる */
export function waitsOf(hand: Tile[], handSize: number, kinds: number[]): number[] {
  const c = countsOf(hand), out: number[] = [];
  for (const k of kinds) { if (c[k] >= 4) continue; c[k]++; if (isAgariShape(c, handSize)) out.push(k); c[k]--; }
  return out;
}

// ---- 役・符・点数 ----
export type WinCtx = { counts: number[]; win: number; tsumo: boolean; riichi: boolean; ippatsu: boolean; seat: number; round: number; last: boolean; dora: number; cfg: MjConfig };
export type YakuHit = { id: string; name: string; han: number; yakuman?: boolean };
export type WinResult = { yaku: YakuHit[]; han: number; fu: number; yakuman: number; dora: number };
const DRAGONS = [31, 32, 33], WINDS = [27, 28, 29, 30];
const on = (cfg: MjConfig, id: string) => cfg.yaku[id] !== false && (!YAKU.find((y) => y.id === id)?.yakuman || cfg.yakumanOn);
const hit = (id: string, han?: number): YakuHit => { const y = YAKU.find((x) => x.id === id)!; return { id, name: y.name, han: han ?? y.han, yakuman: y.yakuman }; };

function tileYaku(c: number[], cfg: MjConfig): YakuHit[] {
  const ks = c.map((n, k) => (n ? k : -1)).filter((k) => k >= 0), out: YakuHit[] = [];
  const suits = new Set(ks.filter((k) => k < 27).map(suitOf)), honors = ks.some(isHonor);
  if (ks.every((k) => k < 27 && !isYaochu(k)) && on(cfg, "tanyao")) out.push(hit("tanyao"));
  if (ks.every(isHonor) && on(cfg, "tsuuiisou")) out.push(hit("tsuuiisou"));
  else if (ks.every(isTerminal) && on(cfg, "chinroutou")) out.push(hit("chinroutou"));
  else if (ks.every(isYaochu) && on(cfg, "honroutou")) out.push(hit("honroutou"));
  if (ks.every((k) => [19, 20, 21, 23, 25, 32].includes(k)) && on(cfg, "ryuuiisou")) out.push(hit("ryuuiisou"));
  if (suits.size === 1) { if (!honors && on(cfg, "chinitsu")) out.push(hit("chinitsu")); else if (honors && on(cfg, "honitsu")) out.push(hit("honitsu")); }
  return out;
}
type Place = { type: "pair" | "meld"; wait: string; idx: number };
function fuOf(pair: number, ms: Meld[], pl: Place, tsumo: boolean, pinfu: boolean, seat: number, round: number) {
  if (pinfu) return tsumo ? 20 : 30;
  let fu = 20 + (tsumo ? 0 : 10) + (tsumo ? 2 : 0);
  ms.forEach((m, i) => {
    if (m.t !== "tri") return;
    const open = !tsumo && pl.type === "meld" && pl.idx === i;
    const base = isYaochu(m.k) ? 8 : 4;
    fu += open ? base / 2 : base;
  });
  if (DRAGONS.includes(pair)) fu += 2;
  if (pair === seat) fu += 2;
  if (pair === round) fu += 2;
  if (["kanchan", "penchan", "tanki"].includes(pl.wait)) fu += 2;
  return Math.ceil(fu / 10) * 10;
}
/** あがれるか（役あり）を調べて、いちばん高い点になる読み方の結果を返す。役がなければ null */
export function evalWin(x: WinCtx): WinResult | null {
  const { counts: c, cfg } = x;
  const sets = (cfg.handSize - 1) / 3;
  const common: YakuHit[] = [];
  if (x.riichi && on(cfg, "riichi")) common.push(hit("riichi"));
  if (x.riichi && x.ippatsu && on(cfg, "ippatsu")) common.push(hit("ippatsu"));
  if (x.tsumo && on(cfg, "tsumo")) common.push(hit("tsumo"));
  if (x.last && on(cfg, "haitei")) common.push(hit("haitei"));
  const results: WinResult[] = [];
  const finish = (yaku: YakuHit[], fu: number) => {
    const ym = yaku.filter((y) => y.yakuman);
    if (ym.length) { results.push({ yaku: ym, han: 13 * ym.length, fu, yakuman: ym.length, dora: 0 }); return; }
    if (yaku.length === 0) return;
    const han = yaku.reduce((a, y) => a + y.han, 0) + x.dora;
    results.push({ yaku: x.dora > 0 ? [...yaku, { id: "dora", name: "ドラ", han: x.dora }] : yaku, han, fu, yakuman: han >= 13 && cfg.yakumanOn ? 1 : 0, dora: x.dora });
  };
  if (cfg.handSize === 13 && isKokushi(c) && on(cfg, "kokushi")) finish([hit("kokushi")], 0);
  if (cfg.handSize === 13 && isChiitoi(c) && on(cfg, "chiitoi")) finish([...common, ...tileYaku(c, cfg), hit("chiitoi")], 25);
  for (const d of decompose(c, sets)) {
    const ms = d.melds;
    const places: Place[] = [];
    if (d.pair === x.win) places.push({ type: "pair", wait: "tanki", idx: -1 });
    ms.forEach((m, i) => {
      if (m.t === "tri" && m.k === x.win) places.push({ type: "meld", wait: "shanpon", idx: i });
      if (m.t === "seq" && x.win >= m.k && x.win <= m.k + 2) {
        const pos = x.win - m.k, s = m.k % 9;
        places.push({ type: "meld", idx: i, wait: pos === 1 ? "kanchan" : pos === 0 ? (s === 6 ? "penchan" : "ryanmen") : (s === 0 ? "penchan" : "ryanmen") });
      }
    });
    for (const pl of places) {
      const open = (i: number) => !x.tsumo && pl.type === "meld" && pl.idx === i;
      const tris = ms.map((m, i) => ({ m, i })).filter((o) => o.m.t === "tri"), seqs = ms.filter((m) => m.t === "seq");
      const yaku: YakuHit[] = [...common, ...tileYaku(c, cfg)];
      const add = (id: string, han?: number) => { if (on(cfg, id)) yaku.push(hit(id, han)); };
      const yakuhaiPair = DRAGONS.includes(d.pair) || d.pair === x.seat || d.pair === x.round;
      const pinfu = seqs.length === ms.length && !yakuhaiPair && pl.wait === "ryanmen";
      if (pinfu) add("pinfu");
      const cnt: Record<number, number> = {}; for (const m of seqs) cnt[m.k] = (cnt[m.k] ?? 0) + 1;
      let pairs = 0; for (const v of Object.values(cnt)) pairs += Math.floor(v / 2);
      if (pairs >= 2 && sets === 4) add("ryanpeikou"); else if (pairs >= 1) add("iipeikou");
      let yh = 0; for (const { m } of tris) { if (DRAGONS.includes(m.k)) yh++; if (m.k === x.seat) yh++; if (m.k === x.round) yh++; }
      for (let i = 0; i < yh; i++) add("yakuhai");
      if (seqs.some((a) => a.k < 9 && seqs.some((b) => b.k === a.k + 9) && seqs.some((b) => b.k === a.k + 18))) add("sanshoku");
      if ([0, 9, 18].some((b) => [0, 3, 6].every((o) => seqs.some((m) => m.k === b + o)))) add("ittsu");
      if (tris.length === ms.length && ms.length > 0) add("toitoi");
      const conc = tris.filter((o) => !open(o.i)).length;
      if (conc >= 3 && sets === 4) { if (conc === 4) add("suuankou"); else add("sanankou"); }
      const dTri = tris.filter((o) => DRAGONS.includes(o.m.k)).length, wTri = tris.filter((o) => WINDS.includes(o.m.k)).length;
      if (dTri === 3) add("daisangen"); else if (dTri === 2 && DRAGONS.includes(d.pair)) add("shousangen");
      if (sets === 4) { if (wTri === 4) add("daisuushii"); else if (wTri === 3 && WINDS.includes(d.pair)) add("shousuushii"); }
      const groups = [...ms.map((m) => (m.t === "seq" ? [m.k, m.k + 2] : [m.k])), [d.pair]];
      if (seqs.length > 0 && groups.every((g) => g.some(isYaochu))) { if (!groups.some((g) => g.some(isHonor))) add("junchan"); else add("chanta"); }
      const ids = new Set(yaku.map((y) => y.id));
      const drop = (id: string) => { const i = yaku.findIndex((y) => y.id === id); if (i >= 0) yaku.splice(i, 1); };
      if (ids.has("chinitsu")) drop("honitsu");
      if (ids.has("junchan")) drop("chanta");
      if (ids.has("ryanpeikou")) drop("iipeikou");
      finish(yaku, fuOf(d.pair, ms, pl, x.tsumo, pinfu, x.seat, x.round));
    }
  }
  if (results.length === 0) return null;
  const score = (r: WinResult) => r.yakuman * 1e6 + r.han * 1e3 + r.fu;
  return results.sort((a, b) => score(b) - score(a))[0];
}
/** あがった人が受けとる点（負けた側がはらう合計） */
export function pointsOf(r: WinResult, dealer: boolean, cfg: MjConfig): { base: number; total: number; label: string } {
  let base: number, label = "";
  if (r.yakuman > 0) { base = 8000 * r.yakuman; label = r.yakuman > 1 ? `${r.yakuman}倍役満` : "役満"; }
  else if (r.han >= 11) { base = 6000; label = "三倍満"; }
  else if (r.han >= 8) { base = 4000; label = "倍満"; }
  else if (r.han >= 6) { base = 3000; label = "跳満"; }
  else if (r.han >= 5) { base = 2000; label = "満貫"; }
  else {
    base = r.fu * 2 ** (r.han + 2);
    if (base >= 2000 || (cfg.kiriage && base >= 1920)) { base = 2000; label = "満貫"; }
  }
  return { base, total: Math.ceil((base * (dealer ? 6 : 4)) / 100) * 100, label };
}
/** ドラ表示牌の、つぎの牌（使っている牌だけで、ぐるっとまわる） */
export function doraFrom(indicator: Tile, kinds: number[]): number {
  const k = kindOf(indicator);
  const group = k < 27 ? Array.from({ length: 9 }, (_, i) => suitOf(k) * 9 + i) : k < 31 ? WINDS : DRAGONS;
  const ring = group.filter((g) => kinds.includes(g));
  const i = ring.indexOf(k);
  return ring[(i + 1) % ring.length];
}
