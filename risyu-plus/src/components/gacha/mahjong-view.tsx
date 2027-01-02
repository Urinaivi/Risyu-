"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button, Card, ErrorText } from "@/components/ui";
import { callApi } from "@/lib/api-client";
import { showTicketGet } from "@/lib/gacha/ticket-popup";
import { YAKU, isHonor, kindOf, isRed, numOf, suitOf, tileName } from "@/lib/gacha/mahjong";
import type { MjState, MjView } from "@/lib/gacha/mahjong-types";
import { playSfx } from "@/lib/sfx";

const SUIT_CH = ["萬", "筒", "索"];
const COLOR = ["#b3303a", "#2a5fa8", "#2a7a45"];

/** 牌1枚（絵ではなく、文字で表す） */
function Tile({ t, size = "md", sel, dim, onClick, label }: { t: number; size?: "sm" | "md"; sel?: boolean; dim?: boolean; onClick?: () => void; label?: string }) {
  const k = kindOf(t), red = isRed(t), honor = isHonor(k);
  const dims = size === "md" ? "min-w-0 max-w-[34px] flex-1 aspect-[5/7] text-[clamp(11px,3.5vw,17px)]" : "h-[26px] w-[19px] text-[11px]";
  const color = honor ? (k === 32 ? "#2a7a45" : k === 33 ? "#b3303a" : "#222") : COLOR[suitOf(k)];
  const Cmp = onClick ? "button" : "div";
  return (
    <Cmp type={onClick ? "button" : undefined} onClick={onClick} aria-label={label ?? tileName(k)}
      className={`relative flex shrink-0 flex-col items-center justify-center rounded-[5px] border font-extrabold leading-none shadow-sm transition-transform ${dims} ${red ? "border-red-400 bg-red-50" : "border-[#d8cdb8] bg-[#fffaf0]"} ${sel ? "-translate-y-2 ring-2 ring-primary" : ""} ${dim ? "opacity-40" : ""}`}
      style={{ color }}>
      {honor ? <span>{k === 31 ? "白" : tileName(k)}</span> : <><span>{numOf(k)}</span><span className="text-[0.62em]">{SUIT_CH[suitOf(k)]}</span></>}
      {red && <span className="absolute right-0.5 top-0.5 h-1.5 w-1.5 rounded-full bg-red-500" />}
    </Cmp>
  );
}
const Back = ({ n }: { n: number }) => <div className="flex flex-wrap gap-0.5">{Array.from({ length: n }, (_, i) => <div key={i} className="h-[24px] w-[17px] rounded-[4px] border border-[#b89f7a] bg-gradient-to-b from-[#e6a8b8] to-[#c77d93]" />)}</div>;
const Discards = ({ list }: { list: { t: number; riichi: boolean }[] }) => (
  <div className="flex min-h-[30px] flex-wrap gap-0.5">{list.map((d, i) => <div key={i} className={d.riichi ? "rotate-90 mx-1" : ""}><Tile t={d.t} size="sm" /></div>)}</div>
);

export function MahjongView() {
  const [st, setSt] = useState<MjState | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sel, setSel] = useState<number | null>(null);
  const [showFinal, setShowFinal] = useState(false);
  const paid = useRef<string | null>(null);
  const seen = useRef<string>("");

  const load = useCallback(async () => {
    const r = await callApi<MjState>("GET", "/api/gacha/mahjong");
    if (r.ok) { setSt(r.data); setErr(null); } else setErr(r.message);
  }, []);
  useEffect(() => { const t = setTimeout(() => void load(), 0); return () => clearTimeout(t); }, [load]);
  // 数秒ごとに最新の盤面を取りにいく（画面が見えているときだけ）
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === "visible" && !busy) void load(); }, 2500);
    return () => clearInterval(t);
  }, [load, busy]);

  const g = st?.game ?? null;
  // 盤面が動いたら、選択をはずして音を鳴らす／終わったらチケットのポップアップ
  useEffect(() => {
    if (!g) return;
    const key = `${g.id}:${g.version}`;
    if (seen.current && seen.current !== key) {
      const t = setTimeout(() => {
        setSel(null);
        if (g.turn === g.me && g.phase !== "result") playSfx("tick");
        if (g.phase === "result" && g.result) playSfx(g.result.winner === g.me ? "perfect" : "step");
      }, 0);
      seen.current = key; return () => clearTimeout(t);
    }
    seen.current = key;
  }, [g]);
  useEffect(() => {
    if (g?.final && g.status === "done" && paid.current !== g.id) {
      paid.current = g.id;
      const n = g.tickets[g.me];
      if (n > 0) showTicketGet(n, "ふたり麻雀");
    }
  }, [g]);

  async function post(path: string, body: unknown) {
    if (busy) return;
    setBusy(true); setErr(null);
    const r = await callApi<MjState>("POST", path, body);
    setBusy(false);
    if (r.ok) setSt(r.data); else { setErr(r.message); void load(); }
  }
  const act = (action: Record<string, unknown>) => g && post("/api/gacha/mahjong/act", { gameId: g.id, version: g.version, action });
  const discard = (t: number, riichi = false) => { setSel(null); void act({ type: "discard", tile: t, riichi }); };

  if (!st) return <div className="flex flex-col gap-3"><Head /><ErrorText message={err} />{!err && <p className="py-8 text-center text-sm text-muted">読み込み中…</p>}</div>;

  // ---- ロビー ----
  if (!g || (g.status === "waiting" && g.me === 1)) {
    const c = st.cfg;
    return (
      <div className="flex flex-col gap-4">
        <Head />
        <ErrorText message={err} />
        <Card title="ふたり麻雀">
          <p className="text-sm">{st.partner ?? "あいて"}と、それぞれのスマホで対戦！ふたりが「対戦する」を押すと、はじまります。</p>
          {g && g.status === "waiting" && <p className="mt-2 rounded-xl bg-accent-soft p-3 text-sm font-bold">💬 {g.names[0]}さんが、まっています！</p>}
          <div className="mt-3 grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl bg-accent-soft/60 p-2"><p className="text-[11px] text-muted">今日のこり</p><p className="text-lg font-extrabold">{st.left}<span className="text-xs"> 回</span></p></div>
            <div className="rounded-xl bg-accent-soft/60 p-2"><p className="text-[11px] text-muted">通算</p><p className="text-lg font-extrabold">{st.stats.wins}<span className="text-xs"> 勝/{st.stats.plays}戦</span></p></div>
            <div className="rounded-xl bg-accent-soft/60 p-2"><p className="text-[11px] text-muted">チケット</p><p className="text-lg font-extrabold">{c.playTickets}<span className="text-xs">＋勝ち{c.winTickets}</span></p></div>
          </div>
          <Button busy={busy} disabled={st.left <= 0 || !st.partner} onClick={() => void post("/api/gacha/mahjong/join", {})} >{st.left <= 0 ? "今日はおしまい" : g?.status === "waiting" ? "参加する！" : "対戦する"}</Button>
        </Card>
        <Card title="今日のルール">
          <ul className="flex list-disc flex-col gap-1 pl-5 text-sm">
            <li>二人打ち。{c.hands}局で、持ち点 {c.startPoints} 点スタート。点が多いほうの勝ち</li>
            <li>配牌は{c.handSize}枚。牌は全部で {c.tileCount} 枚（ふつうの麻雀より少なめ）</li>
            <li>ポン・チー・カンはなし。ツモ・ロン・リーチ（{c.riichiStick}点）だけ</li>
            <li>ドラ：{c.dora ? "あり" : "なし"}／裏ドラ：{c.dora && c.uraDora ? "あり" : "なし"}／赤ドラ：{c.redDora ? "あり" : "なし"}／役満：{c.yakumanOn ? "あり" : "なし"}</li>
            <li>使える役：{YAKU.filter((y) => c.yakuOn.includes(y.id)).map((y) => y.name.replace(/（.*/, "")).join("・")}</li>
          </ul>
        </Card>
      </div>
    );
  }
  if (g.status === "waiting") {
    return (
      <div className="flex flex-col gap-4"><Head /><ErrorText message={err} />
        <Card title="あいてを待っています…"><p className="text-sm">{st.partner ?? "あいて"}がこの画面をひらいて「参加する」を押すと、はじまります。このまま待っててね（自動で切りかわります）。</p>
          <Button variant="ghost" busy={busy} onClick={() => void act({ type: "abandon" })}>やめる</Button></Card></div>
    );
  }

  const me = g.me, op = (1 - me) as 0 | 1;
  const myTurn = g.turn === me;
  const r = g.result;

  // ---- 局の結果／対戦の結果 ----
  if (g.status === "cancelled") {
    return (<div className="flex flex-col gap-4"><Head /><Card title="対戦はおしまいになりました"><p className="text-sm">この対戦では、チケットはもらえません。</p><Button onClick={() => void act({ type: "close" })}>もどる</Button></Card></div>);
  }
  if (g.status === "done" && g.final && (showFinal || !r)) {
    const w = g.winner;
    return (
      <div className="flex flex-col gap-4"><Head />
        <Card title={w === "tie" ? "引き分け！" : w === me ? "🎉 あなたの勝ち！" : "また今度！"}>
          <div className="grid grid-cols-2 gap-2 text-center">
            {[me, op].map((s) => (
              <div key={s} className={`rounded-xl p-3 ${w === s ? "bg-accent-soft" : "bg-accent-soft/40"}`}>
                <p className="text-xs text-muted">{g.names[s]}{s === me ? "（あなた）" : ""}</p><p className="text-2xl font-extrabold">{g.points[s]}</p>
                <p className="text-xs">🎫 +{g.tickets[s]}</p>
              </div>))}
          </div>
          <p className="mt-2 text-xs text-muted">遊んだぶんのチケット＋勝ちボーナスを受けとりました。</p>
          <Button onClick={() => void act({ type: "close" })}>もどる</Button>
        </Card>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <Head />
      <ErrorText message={err} />
      <div className="flex items-center justify-between rounded-xl bg-accent-soft/60 px-3 py-1.5 text-xs font-bold">
        <span>{g.handNo + 1}/{g.hands}局　親：{g.names[g.dealer]}</span>
        <span className="flex items-center gap-1">ドラ表示 {g.dora.map((d, i) => <Tile key={i} t={d} size="sm" />)}</span>
        <span>山 {g.wallLeft}</span>
      </div>
      {/* あいて */}
      <div className="rounded-xl border border-border p-2">
        <div className="mb-1 flex items-center justify-between text-sm"><b>{g.names[op]}{g.riichi[op] && <span className="ml-1 rounded bg-red-500 px-1 text-[10px] text-white">リーチ</span>}</b><b>{g.points[op]}点</b></div>
        <Back n={g.oppCount + (g.oppDrawn ? 1 : 0)} />
        <div className="mt-1"><Discards list={g.discards[op]} /></div>
      </div>
      {/* まんなか */}
      <div className="min-h-9 rounded-xl bg-accent-soft p-2 text-center text-sm font-bold">
        {r ? "局がおわりました" : g.phase === "ron" ? (myTurn ? <>あいてが <Tile t={g.last!.tile} size="sm" /> を切りました{g.canRon ? "：ロンできるよ！" : "（ロンできません）"}</> : "あいてが考え中…") : myTurn ? "あなたの番です" : "あいての番です…"}
        {g.pot > 0 && <span className="ml-2 text-xs text-muted">場のリーチ棒 {g.pot}点</span>}
      </div>
      {/* じぶん */}
      <div className="rounded-xl border border-primary/40 p-2">
        <Discards list={g.discards[me]} />
        <div className="mb-1 mt-2 flex items-center justify-between text-sm"><b>{g.names[me]}（あなた）{g.riichi[me] && <span className="ml-1 rounded bg-red-500 px-1 text-[10px] text-white">リーチ</span>}{g.furiten && <span className="ml-1 rounded bg-gray-500 px-1 text-[10px] text-white">フリテン</span>}</b><b>{g.points[me]}点</b></div>
        <div className="flex items-end gap-1 pb-2 pt-3">
          <div className="flex min-w-0 flex-[13] gap-0.5">
            {g.myHand.map((t, i) => {
              const ok = myTurn && g.phase === "discard" && (!g.riichi[me]);
              return <Tile key={`${t}-${i}`} t={t} sel={sel === t && ok} onClick={ok ? () => (sel === t ? discard(t) : setSel(t)) : undefined} />;
            })}
          </div>
          {g.myDrawn !== null && (
            <div data-drawn="1" className="ml-1.5 flex min-w-0 flex-1"><Tile t={g.myDrawn} sel={sel === g.myDrawn} onClick={myTurn && g.phase === "discard" ? () => (sel === g.myDrawn ? discard(g.myDrawn!) : setSel(g.myDrawn)) : undefined} /></div>
          )}
        </div>
        {(() => {
          const dw = sel !== null ? g.discardWaits.find((d) => d.tile === sel) : undefined;
          const waits = dw?.waits ?? (g.myDrawn === null ? g.waits : []);
          return waits.length > 0 ? <p className="text-xs">{dw ? "これを切ると、" : ""}テンパイ！ まち：{waits.map((k) => tileName(k)).join("・")}</p> : <p className="text-xs text-muted">{myTurn && g.phase === "discard" ? "牌をタップ→もういちどタップで切ります" : ""}</p>;
        })()}
        {g.phase !== "result" && (
          <div className="mt-2 flex flex-wrap gap-2">
            {g.canTsumo && <Button busy={busy} onClick={() => void act({ type: "tsumo" })}>ツモ！</Button>}
            {g.phase === "ron" && myTurn && (<>{g.canRon && <Button busy={busy} onClick={() => void act({ type: "ron" })}>ロン！</Button>}<Button variant="ghost" busy={busy} onClick={() => void act({ type: "pass" })}>{g.canRon ? "見送る" : "つぎへ"}</Button></>)}
            {sel !== null && g.phase === "discard" && myTurn && (<>
              <Button busy={busy} onClick={() => discard(sel)}>これを切る</Button>
              {g.riichiTiles.includes(sel) && <Button variant="ghost" busy={busy} onClick={() => discard(sel, true)}>リーチして切る</Button>}
            </>)}
            {g.canAbandon && <Button variant="danger" busy={busy} onClick={() => void act({ type: "abandon" })}>あいてが戻らないので、やめる</Button>}
          </div>
        )}
      </div>
      {r && (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/50 p-3 sm:items-center">
          <div className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-2xl bg-surface p-4 shadow-xl">
            <h2 className="text-lg font-extrabold text-primary">{r.kind === "draw" ? "流局" : `${g.names[r.winner!]}の${r.kind === "tsumo" ? "ツモ" : "ロン"}！ ${r.label}`}</h2>
            {r.kind !== "draw" && (<>
              <div className="my-2 flex flex-wrap gap-0.5">{r.hands[r.winner!].map((t, i) => <Tile key={i} t={t} size="sm" label={t === r.winTile ? "あがり牌" : undefined} />)}</div>
              <p className="text-xs">ドラ表示：{r.dora.map((d) => tileName(kindOf(d))).join("・") || "なし"}{r.ura.length > 0 && `／裏ドラ表示：${r.ura.map((d) => tileName(kindOf(d))).join("・")}`}</p>
              <ul className="my-2 flex flex-col gap-0.5 text-sm">{r.yaku.map((y, i) => <li key={i} className="flex justify-between"><span>{y.name}</span><b>{y.han >= 13 ? "役満" : `${y.han}飜`}</b></li>)}</ul>
              <p className="text-sm">{r.yakuman > 0 ? "" : `${r.han}飜 ${r.fu}符`}</p>
            </>)}
            {r.kind === "draw" && <p className="my-2 text-sm">山がなくなりました。テンパイ：{[me, op].map((s) => `${g.names[s]} ${r.tenpai[s] ? "○" : "×"}`).join("　")}</p>}
            <div className="my-2 grid grid-cols-2 gap-2 text-center">{[me, op].map((s) => (<div key={s} className="rounded-xl bg-accent-soft/60 p-2"><p className="text-xs">{g.names[s]}</p><p className="text-xl font-extrabold">{g.points[s]}</p><p className={`text-xs font-bold ${r.delta[s] >= 0 ? "text-green-700" : "text-red-600"}`}>{r.delta[s] > 0 ? "+" : ""}{r.delta[s]}</p></div>))}</div>
            {g.final ? (
              g.status === "done"
                ? <Button onClick={() => setShowFinal(true)}>対戦の結果を見る</Button>
                : <p className="text-center text-sm">対戦の結果を集計中…</p>
            ) : g.ready[me] ? <p className="text-center text-sm text-muted">{g.names[op]}を待っています…</p> : <Button busy={busy} onClick={() => void act({ type: "next" })}>つぎの局へ</Button>}
          </div>
        </div>
      )}
    </div>
  );
}
function Head() {
  return (
    <div className="flex items-center justify-between gap-3">
      <h1 className="text-xl font-bold text-primary">🀄 ふたり麻雀</h1>
      <Link href="/gacha/minigame" className="rounded-full border-2 border-border px-3 py-2 text-sm font-bold">← ミニゲームへ</Link>
    </div>
  );
}
export type { MjView };
