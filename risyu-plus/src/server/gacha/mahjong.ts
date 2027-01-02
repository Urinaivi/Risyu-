import { randomInt } from "node:crypto";
import { jstToday } from "../../lib/date";
import { query, withTx, type Tx } from "../db";
import { ApiError } from "../errors";
import { grant, lockWallet } from "./service";
import {
  DEFAULT_MJ, YAKU_IDS, checkConfig, countsOf, doraFrom, enabledKinds, evalWin, isRed, kindOf, pointsOf, totalTiles, waitsOf, wallTiles,
  type MjConfig, type Tile, type WinResult,
} from "../../lib/gacha/mahjong";
import type { MjCfgPublic, MjHandResult, MjState, MjView } from "../../lib/gacha/mahjong-types";

// ふたり麻雀：サーバーが審判。山・相手の手牌はサーバーだけが持ち、画面には自分の牌だけを返す。
// ・鳴き（ポン・チー・カン）なしの二人打ち。1回の操作ごとに version が上がり、古い画面からの操作ははじく
// ・チケットは、対戦が終わった瞬間に1回だけ渡す（遊んだぶん＋勝ちボーナス）。途中でやめたら渡さない

const CFG_KEY = "mahjong_cfg";
const STALE_SEC = 120;

const isInt = (v: unknown, lo: number, hi: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi;
const bool = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d);
export function normalizeConfig(raw: unknown): MjConfig {
  const D = DEFAULT_MJ, r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const t = (r.tiles && typeof r.tiles === "object" ? r.tiles : {}) as Record<string, unknown>;
  const y = (r.yaku && typeof r.yaku === "object" ? r.yaku : {}) as Record<string, unknown>;
  const hs = r.handSize === 7 || r.handSize === 10 || r.handSize === 13 ? r.handSize : D.handSize;
  const copies = isInt(t.copies, 1, 4) ? t.copies : D.tiles.copies;
  const red = (v: unknown, d: number) => (isInt(v, 0, copies) ? v : Math.min(d, copies));
  return {
    maxGames: isInt(r.maxGames, 1, 50) ? r.maxGames : D.maxGames,
    playTickets: isInt(r.playTickets, 0, 1000) ? r.playTickets : D.playTickets,
    winTickets: isInt(r.winTickets, 0, 1000) ? r.winTickets : D.winTickets,
    hands: isInt(r.hands, 1, 16) ? r.hands : D.hands,
    startPoints: isInt(r.startPoints, 1000, 200000) ? r.startPoints : D.startPoints,
    handSize: hs,
    renchan: bool(r.renchan, D.renchan),
    riichiStick: isInt(r.riichiStick, 0, 10000) ? r.riichiStick : D.riichiStick,
    tenpaiPay: isInt(r.tenpaiPay, 0, 10000) ? r.tenpaiPay : D.tenpaiPay,
    tobi: bool(r.tobi, D.tobi), kiriage: bool(r.kiriage, D.kiriage), yakumanOn: bool(r.yakumanOn, D.yakumanOn),
    deadWall: isInt(r.deadWall, 2, 30) ? r.deadWall : D.deadWall,
    tiles: {
      man: t.man === "none" || t.man === "19" || t.man === "all" ? t.man : D.tiles.man,
      pin: bool(t.pin, D.tiles.pin), sou: bool(t.sou, D.tiles.sou), honors: bool(t.honors, D.tiles.honors), copies,
      redMan: red(t.redMan, D.tiles.redMan), redPin: red(t.redPin, D.tiles.redPin), redSou: red(t.redSou, D.tiles.redSou),
    },
    dora: bool(r.dora, D.dora), uraDora: bool(r.uraDora, D.uraDora), redDora: bool(r.redDora, D.redDora),
    yaku: Object.fromEntries(YAKU_IDS.map((i) => [i, bool(y[i], true)])),
  };
}
export async function getConfig(q: Pick<Tx, "query"> = { query }): Promise<MjConfig> {
  const r = await q.query<{ value: string }>(`select value from public.points_meta where key = $1`, [CFG_KEY]);
  let raw: unknown = {};
  try { raw = r[0] ? JSON.parse(r[0].value) : {}; } catch { raw = {}; }
  const c = normalizeConfig(raw);
  return checkConfig(c) ? DEFAULT_MJ : c;      // こわれた設定のときは、初期設定で遊べるようにする
}
export async function putConfig(c: MjConfig): Promise<MjConfig> {
  const n = normalizeConfig(c);
  const bad = checkConfig(n);
  if (bad) throw new ApiError("bad_request", bad);
  await query(`insert into public.points_meta (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value`, [CFG_KEY, JSON.stringify(n)]);
  return getConfig();
}
const publicCfg = (c: MjConfig): MjCfgPublic => ({
  maxGames: c.maxGames, playTickets: c.playTickets, winTickets: c.winTickets, hands: c.hands, startPoints: c.startPoints, handSize: c.handSize,
  riichiStick: c.riichiStick, dora: c.dora, uraDora: c.uraDora, redDora: c.redDora, yakumanOn: c.yakumanOn, renchan: c.renchan, tobi: c.tobi,
  tileCount: totalTiles(c), yakuOn: YAKU_IDS.filter((i) => c.yaku[i] !== false),
});

// ---- 盤面 ----
type Seat = 0 | 1;
type P = { hand: Tile[]; drawn: Tile | null; discards: { t: Tile; riichi: boolean }[]; riichi: boolean; ippatsu: boolean; furiten: boolean };
type Res = MjHandResult & { dealerWon: boolean };
export type St = {
  cfg: MjConfig; handNo: number; dealer: Seat; points: [number, number]; pot: number; wall: Tile[]; dead: Tile[]; p: [P, P];
  turn: Seat; phase: "discard" | "ron" | "result"; last: { seat: Seat; tile: Tile } | null; result: Res | null;
  final: boolean; ready: [boolean, boolean]; winner: Seat | "tie" | null;
};
const other = (s: Seat): Seat => (s === 0 ? 1 : 0);
const sortT = (a: Tile[]) => [...a].sort((x, y) => kindOf(x) - kindOf(y) || x - y);
function shuffle<T>(a: T[]): T[] { const x = [...a]; for (let i = x.length - 1; i > 0; i--) { const j = randomInt(i + 1); [x[i], x[j]] = [x[j], x[i]]; } return x; }

export function newGame(cfg: MjConfig): St {
  const st = { cfg, handNo: 0, dealer: randomInt(2) as Seat, points: [cfg.startPoints, cfg.startPoints] as [number, number], pot: 0 } as St;
  startHand(st);
  return st;
}
function startHand(st: St) {
  const c = st.cfg, w = shuffle(wallTiles(c));
  st.dead = w.splice(0, c.deadWall);
  const mk = (): P => ({ hand: sortT(w.splice(0, c.handSize)), drawn: null, discards: [], riichi: false, ippatsu: false, furiten: false });
  st.p = [mk(), mk()]; st.wall = w; st.last = null; st.result = null; st.ready = [false, false]; st.final = false; st.winner = null;
  st.turn = st.dealer; st.phase = "discard";
  st.p[st.dealer].drawn = st.wall.pop() ?? null;
}
const kindsOf = (c: MjConfig) => enabledKinds(c);
const tilesOf = (p: P) => (p.drawn === null ? p.hand : [...p.hand, p.drawn]);
function doraCount(st: St, tiles: Tile[], riichi: boolean) {
  const c = st.cfg, ks = kindsOf(c);
  let n = 0;
  const inds = c.dora ? [st.dead[0]] : [];
  if (c.dora && c.uraDora && riichi) inds.push(st.dead[1]);
  for (const ind of inds) { const k = doraFrom(ind, ks); n += tiles.filter((t) => kindOf(t) === k).length; }
  if (c.redDora) n += tiles.filter(isRed).length;
  return n;
}
const seatWind = (st: St, s: Seat) => (s === st.dealer ? 27 : 28);
function winOf(st: St, seat: Seat, tiles: Tile[], win: Tile, tsumo: boolean): WinResult | null {
  const p = st.p[seat];
  return evalWin({
    counts: countsOf(tiles), win: kindOf(win), tsumo, riichi: p.riichi, ippatsu: p.ippatsu, seat: seatWind(st, seat), round: 27,
    last: st.wall.length === 0, dora: doraCount(st, tiles, p.riichi), cfg: st.cfg,
  });
}
function isFuriten(st: St, seat: Seat): boolean {
  const p = st.p[seat];
  if (p.furiten) return true;
  const w = waitsOf(p.hand, st.cfg.handSize, kindsOf(st.cfg));
  const dk = new Set(p.discards.map((d) => kindOf(d.t)));
  return w.some((k) => dk.has(k));
}
function ronOf(st: St, seat: Seat): WinResult | null {
  if (!st.last || st.last.seat === seat) return null;
  const p = st.p[seat], t = st.last.tile;
  const r = winOf(st, seat, [...p.hand, t], t, false);
  return r && !isFuriten(st, seat) ? r : null;
}
const tsumoOf = (st: St, seat: Seat): WinResult | null => { const p = st.p[seat]; return p.drawn === null ? null : winOf(st, seat, tilesOf(p), p.drawn, true); };

/** 切ったあとテンパイになる牌（待ちつき） */
function discardChoices(st: St, seat: Seat) {
  const p = st.p[seat], all = tilesOf(p), ks = kindsOf(st.cfg), out: { tile: Tile; waits: number[] }[] = [];
  const seen = new Set<Tile>();
  for (const t of all) {
    if (seen.has(t)) continue; seen.add(t);
    if (p.riichi && t !== p.drawn) continue;
    const rest = [...all]; rest.splice(rest.indexOf(t), 1);
    const w = waitsOf(rest, st.cfg.handSize, ks);
    if (w.length) out.push({ tile: t, waits: w });
  }
  return out;
}
const riichiAllowed = (st: St, seat: Seat) => st.cfg.yaku.riichi !== false && !st.p[seat].riichi && st.points[seat] >= st.cfg.riichiStick && st.wall.length >= 1;

function tenpaiOf(st: St): [boolean, boolean] {
  const ks = kindsOf(st.cfg);
  return [0, 1].map((s) => waitsOf(st.p[s as Seat].hand, st.cfg.handSize, ks).length > 0) as [boolean, boolean];
}
function finishHand(st: St, res: Res) {
  st.result = res; st.phase = "result"; st.ready = [false, false];
  st.points = [st.points[0] + res.delta[0], st.points[1] + res.delta[1]];
  const busted = st.cfg.tobi && (st.points[0] < 0 || st.points[1] < 0);
  st.final = busted || st.handNo + 1 >= st.cfg.hands;
  if (st.final) st.winner = st.points[0] === st.points[1] ? "tie" : st.points[0] > st.points[1] ? 0 : 1;
}
function drawFor(st: St, seat: Seat) {
  if (st.wall.length === 0) {
    const tp = tenpaiOf(st), pay = st.cfg.tenpaiPay;
    const delta: [number, number] = [0, 0];
    if (tp[0] && !tp[1]) { delta[0] = pay; delta[1] = -pay; } else if (tp[1] && !tp[0]) { delta[1] = pay; delta[0] = -pay; }
    finishHand(st, { kind: "draw", winner: null, yaku: [], han: 0, fu: 0, label: "流局", yakuman: 0, delta, hands: [st.p[0].hand, st.p[1].hand], winTile: null, dora: st.cfg.dora ? [st.dead[0]] : [], ura: [], tenpai: tp, dealerWon: tp[st.dealer] });
    return;
  }
  st.p[seat].drawn = st.wall.pop()!; st.turn = seat; st.phase = "discard";
}
function win(st: St, seat: Seat, r: WinResult, tsumo: boolean) {
  const p = st.p[seat], c = st.cfg;
  const pts = pointsOf(r, seat === st.dealer, c);
  const gain = pts.total, loser = other(seat);
  const delta: [number, number] = [0, 0];
  delta[seat] = gain + st.pot; delta[loser] = -gain; st.pot = 0;
  const tiles = tsumo ? tilesOf(p) : [...p.hand, st.last!.tile];
  const hands: [Tile[], Tile[]] = [st.p[0].hand, st.p[1].hand];
  hands[seat] = sortT(tiles);
  finishHand(st, {
    kind: tsumo ? "tsumo" : "ron", winner: seat, yaku: r.yaku.map((y) => ({ name: y.name, han: y.han })), han: r.han, fu: r.fu, label: pts.label || `${r.han}飜${r.fu}符`,
    yakuman: r.yakuman, delta, hands, winTile: tsumo ? p.drawn : st.last!.tile,
    dora: c.dora ? [st.dead[0]] : [], ura: c.dora && c.uraDora && p.riichi ? [st.dead[1]] : [], tenpai: [false, false], dealerWon: seat === st.dealer,
  });
}
function nextHand(st: St) {
  const keep = st.cfg.renchan && st.result!.dealerWon;
  if (!keep) st.dealer = other(st.dealer);
  st.handNo++;
  startHand(st);
}

export type Act =
  | { type: "discard"; tile: number; riichi?: boolean } | { type: "tsumo" } | { type: "ron" } | { type: "pass" } | { type: "next" };
const bad = (m: string) => new ApiError("bad_request", m);
/** 1回の操作をおこなう（反則はエラー）。盤面を直接かきかえる */
export function apply(st: St, seat: Seat, a: Act) {
  if (a.type === "next") {
    if (st.phase !== "result") throw bad("いまは次へ進めません");
    st.ready[seat] = true;
    if (!st.final && st.ready[0] && st.ready[1]) nextHand(st);
    return;
  }
  if (st.phase === "result") throw bad("この局は終わっています");
  if (st.turn !== seat) throw bad("あいての番です");
  const p = st.p[seat];
  if (a.type === "tsumo") {
    if (st.phase !== "discard") throw bad("いまはツモできません");
    const r = tsumoOf(st, seat); if (!r) throw bad("あがれません（役がないか、形がそろっていません）");
    return win(st, seat, r, true);
  }
  if (a.type === "ron") {
    if (st.phase !== "ron") throw bad("いまはロンできません");
    const r = ronOf(st, seat); if (!r) throw bad("ロンできません（役がないか、フリテンです）");
    return win(st, seat, r, false);
  }
  if (a.type === "pass") {
    if (st.phase !== "ron") throw bad("いまは見送れません");
    if (ronOf(st, seat)) p.furiten = true;      // 見送ると、つぎに自分が切るまでロンできない（リーチ中はずっと）
    return drawFor(st, seat);
  }
  if (st.phase !== "discard") throw bad("いまは牌を切れません");
  const all = tilesOf(p);
  if (!all.includes(a.tile)) throw bad("その牌は持っていません");
  if (p.riichi && a.tile !== p.drawn) throw bad("リーチ中は、引いた牌をそのまま切ります");
  const rest = [...all]; rest.splice(rest.indexOf(a.tile), 1);
  let declare = false;
  if (a.riichi) {
    if (!riichiAllowed(st, seat)) throw bad("リーチできません（点数が足りないか、リーチが使えない設定です）");
    if (waitsOf(rest, st.cfg.handSize, kindsOf(st.cfg)).length === 0) throw bad("その牌を切ってもテンパイになりません");
    declare = true;
  }
  p.ippatsu = false;
  if (!p.riichi) p.furiten = false;
  p.hand = sortT(rest); p.drawn = null;
  p.discards.push({ t: a.tile, riichi: declare });
  if (declare) { p.riichi = true; p.ippatsu = true; st.points[seat] -= st.cfg.riichiStick; st.pot += st.cfg.riichiStick; }
  st.last = { seat, tile: a.tile };
  const opp = other(seat);
  if (ronOf(st, opp)) { st.turn = opp; st.phase = "ron"; return; }
  drawFor(st, opp);
}

// ---- 画面用のかたち ----
type Status = "waiting" | "playing" | "done" | "cancelled";
type GameRow = {
  id: string; day: string; host_id: string; guest_id: string | null; status: Status; state: St | null;
  version: number; winner_id: string | null; tickets: Record<string, number>; closed_by: string[]; updated_at: Date;
};
function viewOf(row: GameRow, me: Seat, names: [string, string]): MjView {
  const st = row.state, base = { id: row.id, version: row.version, status: row.status, me, names };
  const stale = Date.now() - new Date(row.updated_at).getTime() > STALE_SEC * 1000;
  if (!st) return { ...base, phase: null, turn: null, dealer: 0, handNo: 0, hands: 0, points: [0, 0], pot: 0, myHand: [], myDrawn: null, oppCount: 0, oppDrawn: false, discards: [[], []], riichi: [false, false], dora: [], wallLeft: 0, canTsumo: false, canRon: false, furiten: false, riichiTiles: [], discardWaits: [], waits: [], last: null, result: null, final: false, ready: [false, false], winner: null, tickets: [0, 0], canAbandon: row.status === "waiting" };
  const p = st.p[me], mine = st.phase !== "result" && st.turn === me;
  const choices = mine && st.phase === "discard" ? discardChoices(st, me) : [];
  const t = row.tickets;
  const out: MjView = {
    ...base, phase: st.phase, turn: st.turn, dealer: st.dealer, handNo: st.handNo, hands: st.cfg.hands, points: st.points, pot: st.pot,
    myHand: p.hand, myDrawn: p.drawn, oppCount: st.p[other(me)].hand.length, oppDrawn: st.p[other(me)].drawn !== null,
    discards: [st.p[0].discards, st.p[1].discards], riichi: [st.p[0].riichi, st.p[1].riichi],
    dora: st.cfg.dora ? [st.dead[0]] : [], wallLeft: st.wall.length,
    canTsumo: mine && st.phase === "discard" && !!tsumoOf(st, me), canRon: mine && st.phase === "ron" && !!ronOf(st, me),
    furiten: st.phase !== "result" && isFuriten(st, me),
    riichiTiles: mine && st.phase === "discard" && riichiAllowed(st, me) ? choices.map((c) => c.tile) : [],
    discardWaits: choices, waits: p.drawn === null ? waitsOf(p.hand, st.cfg.handSize, kindsOf(st.cfg)) : [],
    last: st.last, result: null, final: st.final, ready: st.ready, winner: st.winner,
    tickets: [Number(t[row.host_id] ?? 0), Number(t[row.guest_id ?? ""] ?? 0)], canAbandon: row.status === "playing" && stale,
  };
  if (st.result) { const { dealerWon: _d, ...r } = st.result; void _d; out.result = r; }
  return out;
}

// ---- DB ----
const COLS = `id, to_char(day,'YYYY-MM-DD') as day, host_id, guest_id, status, state, version, winner_id, tickets, closed_by, updated_at`;
async function namesOf(q: Pick<Tx, "query">, a: string, b: string | null): Promise<[string, string]> {
  const r = await q.query<{ id: string; nickname: string }>(`select id, nickname from public.users where id = any($1::uuid[])`, [[a, b].filter(Boolean)]);
  const m = new Map(r.map((x) => [x.id, x.nickname]));
  return [m.get(a) ?? "？", b ? (m.get(b) ?? "？") : "？"];
}
const seatOf = (row: GameRow, uid: string): Seat => (row.host_id === uid ? 0 : 1);
async function playedToday(q: Pick<Tx, "query">, uid: string, day: string) {
  return (await q.query<{ n: number }>(`select count(*)::int as n from public.mahjong_games where day = $1 and guest_id is not null and (host_id = $2 or guest_id = $2)`, [day, uid]))[0].n;
}
async function myGame(q: Pick<Tx, "query">, uid: string, lock = false): Promise<GameRow | null> {
  const r = await q.query<GameRow>(
    `select ${COLS} from public.mahjong_games
      where (host_id = $1 or guest_id = $1)
        and (status in ('waiting','playing') or (status in ('done','cancelled') and not ($1 = any(closed_by)) and updated_at > now() - interval '1 day'))
      order by created_at desc limit 1 ${lock ? "for update" : ""}`, [uid]);
  return r[0] ?? null;
}

export async function getState(userId: string, now = new Date()): Promise<MjState> {
  const cfg = await getConfig(), day = jstToday(now), db = { query } as Pick<Tx, "query">;
  const partner = (await query<{ id: string; nickname: string }>(`select id, nickname from public.users where id <> $1 order by created_at limit 1`, [userId]))[0] ?? null;
  const left = Math.max(0, cfg.maxGames - (await playedToday(db, userId, day)));
  let game: MjView | null = null;
  const mine = await myGame(db, userId);
  if (mine) game = viewOf(mine, seatOf(mine, userId), await namesOf(db, mine.host_id, mine.guest_id));
  else if (partner) {
    const w = (await query<GameRow>(`select ${COLS} from public.mahjong_games where status = 'waiting' and host_id = $1 order by created_at desc limit 1`, [partner.id]))[0];
    if (w) game = viewOf(w, 1, await namesOf(db, w.host_id, null));
  }
  const st = (await query<{ plays: number; wins: number }>(`select count(*)::int as plays, count(*) filter (where winner_id = $1)::int as wins from public.mahjong_games where status = 'done' and (host_id = $1 or guest_id = $1)`, [userId]))[0];
  return { cfg: publicCfg(cfg), left, partner: partner?.nickname ?? null, game, stats: st };
}

/** 「対戦する」：あいてが待っていれば参加、いなければ自分が待つ */
export async function join(userId: string, now = new Date()): Promise<MjState> {
  const cfg = await getConfig(), day = jstToday(now);
  await withTx(async (tx) => {
    await tx.query(`select pg_advisory_xact_lock(hashtext('mahjong_join'))`);
    if (await myGame(tx, userId, true)) return;
    if (!(await tx.query(`select 1 from public.users where id <> $1 limit 1`, [userId]))[0]) throw new ApiError("bad_request", "あいてがまだいません");
    if ((await playedToday(tx, userId, day)) >= cfg.maxGames) throw new ApiError("bad_request", `今日は${cfg.maxGames}回まで遊べます。また明日あそぼう`);
    const w = (await tx.query<GameRow>(`select ${COLS} from public.mahjong_games where status = 'waiting' and host_id <> $1 order by created_at limit 1 for update`, [userId]))[0];
    if (w) {
      if ((await playedToday(tx, w.host_id, day)) >= cfg.maxGames) throw new ApiError("bad_request", "あいては、今日はもう遊べる回数をつかいきりました");
      await tx.query(`update public.mahjong_games set guest_id = $2, status = 'playing', state = $3::jsonb, version = 1, updated_at = now() where id = $1`, [w.id, userId, JSON.stringify(newGame(cfg))]);
    } else {
      await tx.query(`insert into public.mahjong_games (day, host_id) values ($1, $2)`, [day, userId]);
    }
  });
  return getState(userId, now);
}

export type Command = { gameId: string; version: number; action: Act | { type: "abandon" } | { type: "close" } };
export async function act(userId: string, cmd: Command, now = new Date()): Promise<MjState> {
  await withTx(async (tx) => {
    const row = (await tx.query<GameRow>(`select ${COLS} from public.mahjong_games where id = $1 for update`, [cmd.gameId]))[0];
    if (!row || (row.host_id !== userId && row.guest_id !== userId)) throw new ApiError("not_found", "対戦が見つかりません");
    const a = cmd.action;
    if (a.type === "close") {
      if (row.status === "waiting" || row.status === "playing") throw bad("まだ対戦中です");
      if (!row.closed_by.includes(userId)) await tx.query(`update public.mahjong_games set closed_by = array_append(closed_by, $2::uuid) where id = $1`, [row.id, userId]);
      return;
    }
    if (a.type === "abandon") {
      const stale = Date.now() - new Date(row.updated_at).getTime() > STALE_SEC * 1000;
      if (row.status === "waiting") { if (row.host_id !== userId) throw bad("待っているのは、あいての人です"); }
      else if (row.status === "playing") { if (!stale) throw bad(`あいてが考え中かもしれません。${STALE_SEC}秒以上うごきがないときだけ、やめられます`); }
      else throw bad("この対戦はもう終わっています");
      await tx.query(`update public.mahjong_games set status = 'cancelled', version = version + 1, updated_at = now(), finished_at = now() where id = $1`, [row.id]);
      return;
    }
    if (row.status !== "playing" || !row.state) throw bad("この対戦は、いま操作できません");
    if (row.version !== cmd.version) throw new ApiError("conflict", "盤面が更新されました。もういちど見てね");
    const st = row.state, seat = seatOf(row, userId);
    apply(st, seat, a);
    let status: Status = row.status, winnerId: string | null = null, tickets = row.tickets;
    if (st.final && st.phase === "result" && st.result) {
      status = "done";
      winnerId = st.winner === "tie" || st.winner === null ? null : st.winner === 0 ? row.host_id : row.guest_id;
      tickets = {};
      for (const uid of [row.host_id, row.guest_id!]) {
        const w = await lockWallet(tx, uid);
        let n = 0;
        if (st.cfg.playTickets > 0 && (await grant(tx, uid, w, st.cfg.playTickets, "minigame", `mj:${row.id}:${uid}`))) n += st.cfg.playTickets;
        if (winnerId === uid && st.cfg.winTickets > 0 && (await grant(tx, uid, w, st.cfg.winTickets, "minigame_win", `mjwin:${row.id}`))) n += st.cfg.winTickets;
        tickets[uid] = n;
      }
    }
    await tx.query(`update public.mahjong_games set state = $2::jsonb, version = version + 1, status = $3, winner_id = $4, tickets = $5::jsonb, updated_at = now(), finished_at = case when $3 = 'done' then now() else null end where id = $1`,
      [row.id, JSON.stringify(st), status, winnerId, JSON.stringify(tickets)]);
  });
  return getState(userId, now);
}
