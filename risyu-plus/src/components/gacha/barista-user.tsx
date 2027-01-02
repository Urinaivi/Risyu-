"use client";
import { useEffect, useState } from "react";
import { callApi } from "@/lib/api-client";
import { CANVAS_H, CANVAS_W, type Layer } from "@/lib/gacha/avatar";
import type { BaristaState, CustomerNotes } from "@/lib/gacha/barista-types";
import type { Grade } from "@/lib/gacha/barista";
import { AvatarStack } from "./avatar-stack";
import { GameBtn, Panel, Sprite } from "./barista-ui";

const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
const OUT = { win: "勝ち 🎉", lose: "負け", tie: "引き分け", none: "—" } as const;
const GRADE_COL: Record<Grade, string> = { S: "#e0457b", A: "#e8590c", B: "#2f9e44", C: "#1c7ed6", D: "#868e96" };
const rankPct = (st: BaristaState) => (st.rankTo === null ? 100 : Math.min(100, Math.max(0, ((st.exp - st.rankFrom) / (st.rankTo - st.rankFrom)) * 100)));

/** 右上：ユーザーのアイコン・ランク・ランクゲージ。タップでユーザー情報 */
export function UserBadge({ st, me, onClick }: { st: BaristaState | null; me: Layer[] | null; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-label="ユーザー情報を見る" className="flex min-h-12 items-center gap-2 rounded-full border-2 border-[#e8c9bb] bg-[#fff4ee]/95 py-1 pl-1 pr-4 text-left shadow-[0_3px_0_#d9b4a4] active:translate-y-0.5">
      <span className="relative h-10 w-10 shrink-0 overflow-hidden rounded-full border-2 border-[#e8c9bb] bg-[#fde9e2]">
        {me ? <span className="absolute left-1/2 top-0 block -translate-x-1/2" style={{ width: "190%", aspectRatio: `${CANVAS_W} / ${CANVAS_H}` }}><AvatarStack layers={me} fluid label="わたし" /></span> : <span className="flex h-full items-center justify-center text-lg" aria-hidden>☕</span>}
      </span>
      <span className="flex min-w-[5.5rem] flex-col gap-0.5">
        <span className="text-xs font-extrabold leading-none">ランク {st ? st.rank : "–"}</span>
        <span className="h-2.5 overflow-hidden rounded-full bg-[#f1ddd2]"><span className="block h-full rounded-full bg-[#e9799f]" style={{ width: `${st ? rankPct(st) : 0}%` }} /></span>
      </span>
    </button>
  );
}

function Modal({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  return (
    <div className="absolute inset-0 z-[110] flex items-center justify-center bg-[#4a2a1e]/45 p-3" onClick={onClose}>
      <Panel className="max-h-[88dvh] w-full max-w-2xl overflow-y-auto p-4"><div onClick={(e) => e.stopPropagation()}>{children}</div></Panel>
    </div>
  );
}

/** ユーザー情報（ランク・経験値・最高得点・累計回数・成績） */
export function UserModal({ st, me, onClose }: { st: BaristaState; me: Layer[] | null; onClose: () => void }) {
  const total = (Object.values(st.gradeCounts) as number[]).reduce((a, b) => a + b, 0);
  return (
    <Modal onClose={onClose}>
      <div className="mb-2 flex items-center justify-between"><h2 className="text-lg font-extrabold">👤 ユーザー情報</h2><GameBtn variant="sub" className="!min-h-10 !px-4 !text-sm" onClick={onClose}>とじる</GameBtn></div>
      <div className="mb-3 flex items-center gap-3 rounded-2xl bg-white/70 p-3">
        <span className="relative h-16 w-16 shrink-0 overflow-hidden rounded-full border-2 border-[#e8c9bb] bg-[#fde9e2]">
          {me && <span className="absolute left-1/2 top-0 block -translate-x-1/2" style={{ width: "190%", aspectRatio: `${CANVAS_W} / ${CANVAS_H}` }}><AvatarStack layers={me} fluid label="わたし" /></span>}
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-extrabold">ランク {st.rank}：{st.rankName}</p>
          <div className="my-1 h-3 overflow-hidden rounded-full bg-[#f1ddd2]"><div className="h-full rounded-full bg-[#e9799f]" style={{ width: `${rankPct(st)}%` }} /></div>
          <p className="text-xs">経験値 {st.exp}　{st.rankTo === null ? "いちばん上のランクです！" : `次のランクまで あと ${st.rankTo - st.exp}`}</p>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-2 text-center">
        <div className="rounded-2xl bg-white/70 p-2"><p className="text-xs">ハイスコア</p><p className="text-2xl font-extrabold">{st.high ?? "—"}<span className="text-xs"> 点</span></p></div>
        <div className="rounded-2xl bg-white/70 p-2"><p className="text-xs">今日の最高</p><p className="text-2xl font-extrabold">{st.best ?? "—"}<span className="text-xs"> 点</span></p></div>
        <div className="rounded-2xl bg-white/70 p-2"><p className="text-xs">ぜんぶで</p><p className="text-2xl font-extrabold">{st.visits}<span className="text-xs"> 杯</span></p></div>
      </div>
      <div className="mt-2 rounded-2xl bg-white/70 p-2">
        <p className="mb-1 text-center text-xs font-extrabold">満足度の回数（ぜんぶで {total} 回）</p>
        <ul className="grid grid-cols-5 gap-1 text-center">{(["S", "A", "B", "C", "D"] as Grade[]).map((g) => <li key={g}><span className="block text-xl font-extrabold" style={{ color: GRADE_COL[g] }}>{g}</span><span className="text-sm font-bold">{st.gradeCounts[g]}</span></li>)}</ul>
      </div>
      <p className="mt-2 text-center text-xs">いまの給料：基本 {st.salary.base} 枚 ＋ 満足度ボーナス（S {st.salary.bonus.S}／A {st.salary.bonus.A}／B {st.salary.bonus.B}／C {st.salary.bonus.C}／D {st.salary.bonus.D}）<br />いまのチケット {st.tickets.toLocaleString("ja-JP")} 枚</p>
      {st.partner && (
        <div className="mt-2 rounded-2xl bg-white/70 p-2 text-center text-xs">{st.partner.nickname}：今日の最高 {st.partner.best ?? "—"} 点／ハイスコア {st.partnerHigh ?? "—"} 点</div>
      )}
      <p className="mt-2 text-center text-xs">その日の最高の満足度で勝負！ 勝った人は、あしたチケット {st.winBonus} 枚（引き分けはふたりとも）</p>
      {st.partner && (
        <div className="mt-3"><p className="mb-1 text-sm font-extrabold">対戦成績　あなた {st.wins.me} 勝 ー {st.partner.nickname} {st.wins.partner} 勝</p>
          {st.results.length === 0 ? <p className="text-sm">まだ、勝負がついた日はありません。</p> : (
            <ul className="flex flex-col text-sm">{st.results.map((r) => <li key={r.day} className="flex items-center justify-between gap-2 border-b border-[#ecd5c9] py-1.5"><span>{md(r.day)}</span><span>{r.me ?? "—"} 対 {r.partner ?? "—"}</span><span className="font-bold">{OUT[r.outcome]}</span></li>)}</ul>
          )}
        </div>
      )}
    </Modal>
  );
}

/** お客さんの詳細：いままでに分かった好み */
export function CustomerModal({ id, onClose }: { id: string; onClose: () => void }) {
  const [n, setN] = useState<CustomerNotes | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void callApi<CustomerNotes>("GET", `/api/gacha/barista/customer?id=${encodeURIComponent(id)}`).then((r) => { if (!alive) return; if (r.ok) setN(r.data); else setErr(r.message); });
    return () => { alive = false; };
  }, [id]);
  return (
    <Modal onClose={onClose}>
      <div className="mb-2 flex items-center justify-between"><h2 className="text-lg font-extrabold">{n ? `${n.customer.emoji} ${n.customer.name} さん` : "お客さん"}</h2><GameBtn variant="sub" className="!min-h-10 !px-4 !text-sm" onClick={onClose}>とじる</GameBtn></div>
      {err && <p role="alert" className="text-sm font-bold text-[#c0392b]">{err}</p>}
      {!n && !err && <p className="py-4 text-center text-sm">よみこみ中…</p>}
      {n && (
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-3 rounded-2xl bg-white/70 p-3">
            <Sprite n={n.customer.sprite} name={n.customer.name} className="h-20 w-auto shrink-0" />
            <div className="text-sm">
              <p>性格：<b>{n.customer.persona}</b>{n.customer.tail ? <>　口ぐせ：<b>「{n.customer.tail}」</b></> : null}</p>
              <p>来店 {n.visits} 回　最高 {n.bestSatisfaction ?? "—"} 点{n.bestGrade ? `（${n.bestGrade}）` : ""}</p>
            </div>
          </div>
          <div className="rounded-2xl bg-white/70 p-3">
            <h3 className="mb-1 text-sm font-extrabold">💭 いままでに分かった好み</h3>
            {n.days.length === 0 && n.habits.length === 0 ? <p className="text-sm">まだ、くわしいことは分かっていません。質問してみよう！</p> : null}
            {n.habits.length > 0 && <ul className="mb-2 flex flex-col gap-1 text-sm">{n.habits.map((h, i) => <li key={i}>・{h.q} →「{h.a}」</li>)}</ul>}
            {n.days.map((d) => (
              <div key={d.day} className="mb-2 border-t border-[#ecd5c9] pt-1.5 text-sm">
                <p className="text-xs font-extrabold">{md(d.day)}　{d.mood}{d.grade ? `　満足度 ${d.grade}` : ""}</p>
                <ul className="flex flex-col gap-0.5">{d.lines.map((l, i) => <li key={i} className="text-xs">「{l.q}」→ {l.a}</li>)}</ul>
              </div>
            ))}
          </div>
        </div>
      )}
    </Modal>
  );
}
