"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { callApi } from "@/lib/api-client";
import { DISCLAIMER, type CycleInfo } from "@/lib/cycle-calc";
import { addDays, diffDays, weekday } from "@/lib/date";

type Period = { id: string; start: string; end: string | null };
type Day = { date: string; flow: "heavy" | "normal" | "light" | null; irritability: number | null; symptoms: string[] };
type Props = { today: string; cycle: CycleInfo; periods: Period[]; averagePeriod: number | null; partnerName?: string };
const WEEK = ["日", "月", "火", "水", "木", "金", "土"];
const md = (s: string) => `${Number(s.slice(5, 7))}/${Number(s.slice(8, 10))}`;
const FLOW = { heavy: "多め", normal: "ふつう", light: "少なめ" } as const;
const SYMPTOM: Record<string, string> = { headache: "頭痛", cramps: "腹痛", backache: "腰痛", tired: "だるい" };

type Phase = "period" | "pms" | "fertile" | "normal" | "unknown";
const HERO: Record<Phase, { bg: string; border: string; emoji: string; title: string; tips: string[] }> = {
  period: { bg: "from-[#ffe3ee] to-[#f3ecfb]", border: "#f4a9c6", emoji: "🌷", title: "いま、生理中です", tips: ["温かい飲み物を用意してあげよう ☕", "重い荷物は、かわりに持ってあげよう", "予定はゆったりめに。無理をさせないで", "「だいじょうぶ？」のひとことが、うれしいよ"] },
  pms: { bg: "from-[#f3ecfb] to-[#fff0f6]", border: "#c9b4ea", emoji: "🫧", title: "生理の前の時期です", tips: ["気持ちがゆれやすい時期かも。やさしく話を聞こう", "言い合いになりそうなときは、ひと呼吸おこう", "甘いものの差し入れも、きっと喜ぶよ 🍰", "体調は人それぞれ。本人に聞くのがいちばん"] },
  fertile: { bg: "from-[#eafaf3] to-[#fff8e6]", border: "#9fd8c4", emoji: "🌼", title: "元気に過ごしやすい時期です", tips: ["おでかけや、楽しい予定を立てるチャンス", "体調は人それぞれ。本人に聞くのがいちばん"] },
  normal: { bg: "from-[#fff8e6] to-[#fff0f6]", border: "#ffd37a", emoji: "☀️", title: "いつもどおりの時期です", tips: ["体調は人それぞれ。本人に聞くのがいちばん", "いつもの「ありがとう」を、たくさん伝えよう"] },
  unknown: { bg: "from-[#f3ecfb] to-[#fff0f6]", border: "#c9b4ea", emoji: "🌸", title: "予測は、まだありません", tips: ["記録がたまると、ここに予測が出ます"] },
};

function phaseOf(today: string, c: CycleInfo, periods: Period[]) {
  const cur = periods.find((p) => p.start <= today && (p.end === null || p.end >= today));
  if (cur) return { phase: "period" as Phase, day: diffDays(cur.start, today) + 1, left: null as number | null };
  if (c.status === "none" || !c.nextStart) return { phase: "unknown" as Phase, day: null, left: null };
  const left = diffDays(today, c.nextStart);
  if (left >= 1 && left <= 7) return { phase: "pms" as Phase, day: null, left };
  if (left <= 0) return { phase: "pms" as Phase, day: null, left };   // 予定日をすぎている
  const f = c.fertile;
  if (f && today >= f.from && today <= f.to) return { phase: "fertile" as Phase, day: null, left };
  return { phase: "normal" as Phase, day: null, left };
}

/** 彼氏（閲覧のみ）むけの、生理のページ。いまの状態・あと何日・やさしくするヒント・2週間の予定を、見やすく出す */
export function CyclePartnerView({ today, cycle: c, periods, averagePeriod, partnerName }: Props) {
  const [days, setDays] = useState<Day[]>([]);
  useEffect(() => {
    let alive = true;
    callApi<{ details: { date: string; flow: Day["flow"]; irritability: number | null; symptoms: string[] }[] }>("GET", `/api/calendar?month=${today.slice(0, 7)}`).then((r) => { if (alive && r.ok) setDays(r.data.details); });
    return () => { alive = false; };
  }, [today]);
  const ph = phaseOf(today, c, periods);
  const hero = HERO[ph.phase];
  const len = averagePeriod ?? 5;
  const who = partnerName ?? "彼女";
  const todayNote = days.find((d) => d.date === today) ?? null;
  const last = [...periods].sort((a, b) => (a.start < b.start ? 1 : -1))[0] ?? null;
  const cycleLen = last && c.nextStart ? diffDays(last.start, c.nextStart) : null;
  const pos = last && cycleLen ? Math.min(1, Math.max(0, diffDays(last.start, today) / cycleLen)) : null;
  const pct = (d: string) => (last && cycleLen ? Math.min(100, Math.max(0, (diffDays(last.start, d) / cycleLen) * 100)) : 0);
  const strip = Array.from({ length: 14 }, (_, i) => addDays(today, i));
  const mark = (d: string) => {
    const inP = !!c.nextStart && d >= c.nextStart && d < addDays(c.nextStart, len);
    const cur = periods.some((p) => p.start <= d && (p.end === null ? d <= today : p.end >= d));
    return { period: inP || cur, ov: d === c.ovulation, fertile: !!c.fertile && d >= c.fertile.from && d <= c.fertile.to };
  };
  const big = ph.phase === "period" ? { n: ph.day, unit: "日目", sub: `${who}の生理${averagePeriod ? `（ふだんは${averagePeriod}日くらい）` : ""}` }
    : ph.left !== null && ph.left > 0 ? { n: ph.left, unit: "日後", sub: `次の生理の予定日は ${md(c.nextStart!)}` }
    : ph.left !== null ? { n: Math.abs(ph.left), unit: ph.left === 0 ? "きょう" : "日すぎ", sub: "予定日です（前後することがあります）" }
    : null;
  return (
    <div className="flex flex-col gap-4">
      <Link href="/calendar" className="text-sm text-accent-strong underline">← カレンダー</Link>
      <h1 className="text-xl font-semibold text-primary">🌸 {who}のからだのリズム</h1>

      <section aria-label="いまの状態" className={`overflow-hidden rounded-[2rem] border-2 bg-gradient-to-br p-5 text-center shadow-[0_5px_0] ${hero.bg}`} style={{ borderColor: hero.border, boxShadow: `0 5px 0 ${hero.border}` }}>
        <p className="text-5xl" aria-hidden>{hero.emoji}</p>
        <p className="mt-1 text-lg font-extrabold text-[#6b3a56]">{hero.title}</p>
        {big && (
          <p className="mt-2 text-[#6b3a56]"><span className="text-6xl font-extrabold leading-none">{big.n}</span><span className="ml-1 text-xl font-extrabold">{big.unit}</span></p>
        )}
        {big && <p className="mt-1 text-sm font-bold text-[#6b3a56]/80">{big.sub}</p>}
        {c.uncertain && ph.phase !== "period" && <p className="mt-1 text-xs text-[#6b3a56]/70">※ 目安です（{c.uncertainReasons.join("／")}）</p>}
      </section>

      {todayNote && (todayNote.flow || todayNote.irritability || todayNote.symptoms.length > 0) && (
        <section aria-label="きょうの体調" className="rounded-3xl border-2 border-[#f4a9c6] bg-[#fff0f6] p-4">
          <h2 className="mb-2 text-sm font-extrabold text-[#6b3a56]">💬 きょうの体調メモ</h2>
          <div className="flex flex-wrap gap-2 text-sm font-bold">
            {todayNote.flow && <span className="rounded-full bg-white px-3 py-1">量：{FLOW[todayNote.flow]}</span>}
            {todayNote.irritability ? <span className="rounded-full bg-white px-3 py-1">イライラ度：{"●".repeat(todayNote.irritability)}{"○".repeat(Math.max(0, 5 - todayNote.irritability))}</span> : null}
            {todayNote.symptoms.map((s) => <span key={s} className="rounded-full bg-white px-3 py-1">{SYMPTOM[s] ?? s}</span>)}
          </div>
        </section>
      )}

      <section aria-label="やさしくするヒント" className="rounded-3xl border-2 border-[#9fd8c4] bg-gradient-to-br from-[#eafaf3] to-[#fff8e6] p-4">
        <h2 className="mb-2 text-sm font-extrabold text-[#6b3a56]">💝 いま、してあげられること</h2>
        <ul className="flex flex-col gap-2 text-sm">{hero.tips.map((t) => <li key={t} className="rounded-2xl bg-white/80 px-3 py-2 font-medium">{t}</li>)}</ul>
      </section>

      <section aria-label="これからの2週間" className="rounded-3xl border-2 border-[#c9b4ea] bg-white p-3">
        <h2 className="mb-2 px-1 text-sm font-extrabold text-[#6b3a56]">📅 これからの2週間</h2>
        <ol className="grid grid-cols-7 gap-1 text-center">
          {strip.map((d, i) => {
            const m = mark(d);
            return (
              <li key={d} className={`flex flex-col items-center gap-0.5 rounded-2xl py-1.5 text-xs ${i === 0 ? "bg-accent-soft font-extrabold" : ""}`}>
                <span className="text-[10px] text-muted">{WEEK[weekday(d)]}</span>
                <span className="text-sm font-bold">{Number(d.slice(8, 10))}</span>
                <span className="flex h-4 items-center gap-0.5" aria-label={[m.period && "生理の予定", m.ov && "排卵日の目安", m.fertile && "妊娠しやすい時期の目安"].filter(Boolean).join("、") || undefined}>
                  {m.period && <span className="h-3 w-3 rounded-full bg-[#ef6f9b]" title="生理" />}
                  {m.ov && <span className="h-3 w-3 rounded-full border-2 border-[#3aa17e]" title="排卵日" />}
                  {m.fertile && !m.ov && <span className="h-2 w-2 rounded-full bg-[#9fd8c4]" title="妊娠しやすい" />}
                </span>
              </li>
            );
          })}
        </ol>
        <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1 px-1 text-[11px] text-muted"><span><span className="mr-1 inline-block h-2.5 w-2.5 rounded-full bg-[#ef6f9b] align-middle" />生理</span><span><span className="mr-1 inline-block h-2.5 w-2.5 rounded-full border-2 border-[#3aa17e] align-middle" />排卵日の目安</span><span><span className="mr-1 inline-block h-2 w-2 rounded-full bg-[#9fd8c4] align-middle" />妊娠しやすい時期の目安</span></p>
      </section>

      {pos !== null && c.nextStart && (
        <section aria-label="周期のすごろく" className="rounded-3xl border-2 border-[#ffd37a] bg-[#fff8e6] p-4">
          <h2 className="mb-3 text-sm font-extrabold text-[#6b3a56]">🔁 いまは、周期のどのへん？</h2>
          <div className="relative h-5 overflow-visible rounded-full bg-white">
            <div className="absolute inset-y-0 left-0 rounded-l-full bg-[#ffc2d8]" style={{ width: `${(len / (cycleLen ?? 28)) * 100}%` }} />
            {c.fertile && <div className="absolute inset-y-0 bg-[#bfe9d8]" style={{ left: `${pct(c.fertile.from)}%`, width: `${Math.max(2, pct(c.fertile.to) - pct(c.fertile.from))}%` }} />}
            <div className="absolute inset-y-0 rounded-r-full bg-[#e3d6f5]" style={{ left: `${Math.max(0, 100 - (7 / (cycleLen ?? 28)) * 100)}%`, right: 0 }} />
            <span aria-hidden className="absolute -top-2 text-xl" style={{ left: `calc(${pos * 100}% - 0.6rem)` }}>📍</span>
          </div>
          <p className="mt-2 flex flex-wrap gap-x-3 text-[11px] text-muted"><span>🟥 生理</span><span>🟩 妊娠しやすい時期の目安</span><span>🟪 生理の前</span></p>
          <p className="mt-1 text-xs text-muted">ふだんの周期は、だいたい {c.averageCycle}日（{c.shortest}〜{c.longest}日）</p>
        </section>
      )}

      <section aria-label="これまでの記録" className="rounded-3xl border-2 border-[#e8c9bb] bg-white p-4">
        <h2 className="mb-2 text-sm font-extrabold text-[#6b3a56]">🗒 これまでの生理</h2>
        {periods.length === 0 ? <p className="text-sm text-muted">まだ記録がありません。</p> : (
          <ul className="flex flex-col gap-1.5 text-sm">
            {[...periods].sort((a, b) => (a.start < b.start ? 1 : -1)).slice(0, 6).map((p) => (
              <li key={p.id} className="flex items-center justify-between rounded-2xl bg-[#fff8f5] px-3 py-2">
                <span className="font-bold">{md(p.start)}{p.end ? ` 〜 ${md(p.end)}` : " 〜（続いています）"}</span>
                <span className="text-xs text-muted">{p.end ? `${diffDays(p.start, p.end) + 1}日間` : "いま"}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <p className="rounded-xl bg-accent-soft/60 px-3 py-2 text-xs leading-relaxed">{DISCLAIMER}</p>
      <p className="text-center text-xs text-muted">このページは見るだけです（記録は{who}だけが変えられます）。</p>
    </div>
  );
}
