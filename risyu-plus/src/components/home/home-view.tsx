/* eslint-disable @next/next/no-img-element */
"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { GachaHomeCard } from "@/components/gacha/home-avatars";
import { RedDot, useBadges } from "@/components/gacha/badges";
import { Avatar, Who, usePeople } from "@/components/people";
import { ErrorText } from "@/components/ui";
import { APP_VERSION } from "@/lib/version";
import { seenVersion } from "@/app/(app)/whats-new/whats-new";
import { callApi } from "@/lib/api-client";
import { DISCLAIMER } from "@/lib/cycle-calc";
import { formatYen } from "@/lib/money-calc";

type Wish = { id: string; name: string; rating: number; category: string | null };
type Home = {
  today: string;
  me: { id: string; nickname: string; role: "admin" | "member" };
  money: {
    owedToMe: number; iOwe: number; net: number; partnerExists: boolean; partnerName: string | null; openCount: number;
    items: { id: string; title: string; remaining: number; debtorName: string; paidByName: string; occurredOn: string }[];
  };
  cycle: {
    status: "none" | "reference" | "normal"; nextStart: string | null; nextRange: { from: string; to: string } | null;
    overdueDays: number; ovulation: string | null; fertile: { from: string; to: string } | null;
    uncertain: boolean; uncertainReasons: string[]; averagePeriod: number | null; inProgressSince: string | null;
  };
  canEditCycle: boolean;
  wishes: { mine: { openCount: number; top: Wish[] }; partner: { openCount: number; top: Wish[] } };
  letters: { role: "admin" | "member"; unread: number; unseenResolutions: number };
  points: {
    requests: number; notices: number; balance: number; streak: number; todayCleared: boolean; hasGoal: boolean;
    partner: { nickname: string; streak: number; todayCleared: boolean; goal: { dailyLimit: number | null; weeklyLimit: number | null } | null } | null;
  };
};

const md = (s: string) => `${Number(s.slice(5, 7))}/${Number(s.slice(8, 10))}`;
const stars = (n: number) => "★".repeat(n) + "☆".repeat(5 - n);

export function HomeView() {
  const { me } = usePeople();
  const [data, setData] = useState<Home | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [newVer, setNewVer] = useState(false);
  const badges = useBadges();
  useEffect(() => { const t = setTimeout(() => setNewVer(seenVersion() !== APP_VERSION), 0); return () => clearTimeout(t); }, []);

  useEffect(() => {
    let alive = true;
    callApi<Home>("GET", "/api/home").then((r) => {
      if (!alive) return;
      if (r.ok) setData(r.data); else setError(r.message);
    });
    return () => { alive = false; };
  }, []);

  if (!data) return <div className="flex flex-col gap-4"><ErrorText message={error} />{!error && <p className="text-sm text-muted">読み込み中…</p>}</div>;
  const { money: m, cycle: c, letters: l } = data;
  const partner = m.partnerName ?? "相手";

  return (
    <div className="flex flex-col gap-4">
      <h1 className="flex items-center gap-2 text-xl font-bold text-primary"><Avatar person={me} size="md" />ようこそ、{data.me.nickname}さん</h1>

      {newVer && (
        <Link href="/whats-new" className="block rounded-2xl border-2 border-[#ffd37a] bg-[#fff8e6] p-4 text-sm font-bold text-[#6b3a56]">
          🎉 新しいバージョンになりました！（{APP_VERSION}）くわしく見る →
        </Link>
      )}

      <GachaHomeCard />

      {badges && badges.exchange > 0 && (
        <Link href="/gacha/exchange" className="relative block rounded-2xl border-2 border-[#f4a9c6] bg-[#fff0f6] p-4 text-sm font-bold text-[#6b3a56]">
          <RedDot n={badges.exchange} className="-right-1.5 -top-1.5" />
          🎁 アイテム交換のお願いが {badges.exchange} 件届いています。開いて返事をする →
        </Link>
      )}
      {badges && badges.draw > 0 && (
        <Link href="/gacha/draw" className="relative block rounded-2xl border-2 border-[#ffd37a] bg-[#fff8e6] p-4 text-sm font-bold text-[#6b3a56]">
          <RedDot n={badges.draw} className="-right-1.5 -top-1.5" />
          ✨ 新しいガチャが来ました！ 見にいく →
        </Link>
      )}
      {badges && badges.minigame > 0 && (
        <Link href="/gacha/minigame" className="relative block rounded-2xl border-2 border-[#c9b4ea] bg-[#f3ecfb] p-4 text-sm font-bold text-[#6b3a56]">
          <RedDot n={badges.minigame} className="-right-1.5 -top-1.5" />
          🀄 ふたり麻雀で、相手が待っています →
        </Link>
      )}
      {data.points.requests > 0 && (
        <Link href="/points" className="block rounded-2xl border border-accent bg-accent-soft p-4 text-sm font-medium">
          🎁 ご褒美券の使用申請が {data.points.requests} 件届いています。開いて確認する →
        </Link>
      )}
      {data.points.notices > 0 && (
        <Link href="/points" className="block rounded-2xl border border-accent bg-accent-soft p-4 text-sm font-medium">
          🎉 ご褒美券の使用が承認されました。開いて確認する →
        </Link>
      )}
      {l.role === "member" && l.unseenResolutions > 0 && (
        <Link href="/letters" className="block rounded-2xl border border-accent bg-accent-soft p-4 text-sm font-medium">
          送ったお便りが解決済みになりました（{l.unseenResolutions}件）。開いて確認する →
        </Link>
      )}
      {l.role === "admin" && l.unread > 0 && (
        <Link href="/letters" className="block rounded-2xl border border-accent bg-accent-soft p-4 text-sm font-medium">
          未読のお便りが {l.unread} 件あります →
        </Link>
      )}

      {m.openCount > 0 && (
        <Link href="/money" className="block overflow-hidden rounded-3xl border-2 border-[#f4a9c6] bg-gradient-to-br from-[#fff0f6] to-[#f3ecfb] p-4 shadow-[0_4px_0_#f4a9c6] active:translate-y-px">
          <p className="mb-2 flex items-center justify-between text-sm font-extrabold text-[#6b3a56]"><span>💰 お金の差引</span><span className="text-xs font-bold text-accent-strong">一覧へ →</span></p>
          {!m.partnerExists ? (
            <p className="text-sm text-muted">相手がまだ登録されていません。</p>
          ) : (
            <>
              <p className="mb-3 text-lg font-extrabold text-[#6b3a56]" aria-live="polite">
                {m.net === 0 ? "貸し借りはありません" : m.net > 0 ? `${partner}があなたに ${formatYen(m.net)} 返す` : `あなたが${partner}に ${formatYen(-m.net)} 返す`}
              </p>
              <div className="grid grid-cols-2 gap-2 text-center">
                <div className="rounded-2xl bg-white/80 p-2"><p className="text-xs text-muted">{partner}の未払い 合計</p><p className="text-base font-extrabold">{formatYen(m.owedToMe)}</p></div>
                <div className="rounded-2xl bg-white/80 p-2"><p className="text-xs text-muted">あなたの未払い 合計</p><p className="text-base font-extrabold">{formatYen(m.iOwe)}</p></div>
              </div>
            </>
          )}
        </Link>
      )}

      <Link href="/points" className="block rounded-3xl border-2 border-[#ffd37a] bg-gradient-to-br from-[#fff8e6] to-[#fff0f6] p-4 shadow-[0_4px_0_#ffd37a] active:translate-y-px">
        <p className="mb-2 flex items-center justify-between text-sm font-extrabold text-[#6b3a56]"><span>ポイカツ</span><span className="text-xs font-bold text-accent-strong">ひらく →</span></p>
        <p className="mb-2 flex items-center gap-2 text-2xl font-extrabold"><img src="/gacha/ui/point.png" alt="" className="h-9 w-9 object-contain" />{data.points.balance.toLocaleString("ja-JP")}<span className="text-sm">ポイント</span></p>
        <div className="flex flex-wrap gap-2 text-xs font-bold">
          <span className={`rounded-full px-3 py-1 ${data.points.todayCleared ? "bg-[#d9f5df]" : "bg-white/80"}`}>{!data.points.hasGoal ? "今週の目標は未設定" : data.points.todayCleared ? "今日はクリア済み ✓" : "今日はこれからクリア！"}</span>
          <span className="rounded-full bg-white/80 px-3 py-1">🔥 連続 {data.points.streak} 日</span>
        </div>
        {data.points.partner && (
          <div className="mt-3 rounded-2xl bg-white/80 p-3 text-xs">
            <p className="mb-1 font-bold"><Who name={data.points.partner.nickname} size="xs" /> の今週の目標</p>
            <p className="text-sm">{goalText(data.points.partner.goal)}</p>
            <p className="mt-1 text-muted">{data.points.partner.todayCleared ? "今日はクリア済み" : "今日はこれから"}・連続 {data.points.partner.streak} 日</p>
          </div>
        )}
      </Link>

      <Link href="/cycle" className="block rounded-3xl border-2 border-[#c9b4ea] bg-gradient-to-br from-[#f3ecfb] to-[#fff0f6] p-4 shadow-[0_4px_0_#c9b4ea] active:translate-y-px">
        <p className="mb-2 flex items-center justify-between text-sm font-extrabold text-[#6b3a56]"><span>🌸 生理の予定</span><span className="text-xs font-bold text-accent-strong">{data.canEditCycle ? "記録と予測へ →" : "見る（閲覧のみ） →"}</span></p>
        {c.inProgressSince && <p className="mb-2 text-sm font-bold">{md(c.inProgressSince)}から生理の記録が続いています。</p>}
        {c.status === "none" ? (
          <p className="text-sm">記録がまだ足りないため、予測は表示していません。</p>
        ) : (
          <div className="flex flex-col gap-2">
            {c.status === "reference" && <p className="inline-block self-start rounded-full bg-white/80 px-3 py-1 text-xs">参考値（記録が少ない）</p>}
            {cycleLines(c, data.today).map((t) => <p key={t} className="rounded-2xl bg-white/80 px-3 py-2 text-sm font-bold">{t}</p>)}
            {c.uncertain && <p className="text-xs text-muted">※「？」は目安です：{c.uncertainReasons.join("／")}</p>}
          </div>
        )}
        <p className="mt-3 rounded-xl bg-white/60 px-3 py-2 text-xs leading-relaxed">{DISCLAIMER}</p>
      </Link>

      <div className="rounded-3xl border-2 border-[#9fd8c4] bg-gradient-to-br from-[#eafaf3] to-[#fff8e6] p-4 shadow-[0_4px_0_#9fd8c4]">
        <p className="mb-2 flex items-center justify-between text-sm font-extrabold text-[#6b3a56]"><span>🎀 ほしいもの</span><Link href="/wishes" className="text-xs font-bold text-accent-strong">ひらく →</Link></p>
        <div className="grid grid-cols-2 gap-3 text-sm">
          {([["あなた", data.wishes.mine], [`${partner}`, data.wishes.partner]] as const).map(([label, w]) => (
            <div key={label} className="rounded-2xl bg-white/80 p-3">
              <p className="text-xs text-muted">{label === "あなた" ? <Who name={data.me.nickname} size="xs" /> : <Who name={label} size="xs" />}の未購入</p>
              <p className="mb-1 text-lg font-extrabold">{w.openCount}件</p>
              <ul className="flex flex-col gap-1">
                {w.top.map((i) => (
                  <li key={i.id}>
                    <Link href={`/wishes/${i.id}`} className="block min-h-11">
                      <span className="block truncate">{i.name}</span>
                      <span className="text-xs text-accent-strong" aria-label={`ほしい度 ${i.rating}`}>{stars(i.rating)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function goalText(g: { dailyLimit: number | null; weeklyLimit: number | null } | null): string {
  if (!g) return "まだ決まっていません";
  const a: string[] = [];
  if (g.dailyLimit !== null) a.push(`1日 ${g.dailyLimit.toLocaleString("ja-JP")}ポイントまで`);
  if (g.weeklyLimit !== null) a.push(`1週間 ${g.weeklyLimit.toLocaleString("ja-JP")}ポイントまで`);
  return a.join("／");
}

function diffDays(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
}

function cycleLines(c: Home["cycle"], today: string): string[] {
  const q = c.uncertain ? "？" : "";
  const out: string[] = [];
  if (c.nextStart) {
    const d = diffDays(today, c.nextStart);
    if (c.overdueDays > 0 || d < 0) out.push(`生理予定日を${c.overdueDays > 0 ? c.overdueDays : -d}日過ぎています${q}`);
    else if (d === 0) out.push(`今日が生理予定日です${q}${"／いらいらしやすいかも"}`);
    else out.push(`生理予定日まであと${d}日${q}${d <= 7 ? "／いらいらしやすいかも" : ""}`);
  }
  if (c.ovulation) {
    const o = diffDays(today, c.ovulation);
    const inFertile = !!c.fertile && today >= c.fertile.from && today <= c.fertile.to;
    const state = inFertile ? "妊娠しやすい時期" : "妊娠しにくい時期";
    if (o > 0) out.push(`今日は排卵予定日まであと${o}日${q}／${state}`);
    else if (o === 0) out.push(`今日は排卵予定日${q}／${state}`);
    else out.push(`排卵日は過ぎており／${state}${q}`);
  }
  return out;
}
