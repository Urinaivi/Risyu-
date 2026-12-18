/* eslint-disable @next/next/no-img-element */
"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { GachaHomeCard } from "@/components/gacha/home-avatars";
import { Avatar, Who, usePeople } from "@/components/people";
import { Card, ErrorText } from "@/components/ui";
import { callApi } from "@/lib/api-client";
import { DISCLAIMER } from "@/lib/cycle-calc";
import { weekday } from "@/lib/date";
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
    partner: { nickname: string; streak: number; todayCleared: boolean } | null;
  };
};

const WEEK = ["日", "月", "火", "水", "木", "金", "土"];
const md = (s: string) => `${Number(s.slice(5, 7))}/${Number(s.slice(8, 10))}`;
const dayLabel = (s: string) => `${md(s)}（${WEEK[weekday(s)]}）`;
const stars = (n: number) => "★".repeat(n) + "☆".repeat(5 - n);

export function HomeView() {
  const { me } = usePeople();
  const [data, setData] = useState<Home | null>(null);
  const [error, setError] = useState<string | null>(null);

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
  const q = c.uncertain ? "？" : "";

  return (
    <div className="flex flex-col gap-4">
      <h1 className="flex items-center gap-2 text-xl font-bold text-primary"><Avatar person={me} size="md" />ようこそ、{data.me.nickname}さん</h1>

      <GachaHomeCard />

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

      <Card title="お金の差引">
        {!m.partnerExists ? (
          <p className="text-sm text-muted">相手がまだ登録されていません。</p>
        ) : (
          <>
            <p className="mb-2 text-lg font-semibold" aria-live="polite">
              {m.net === 0 ? "貸し借りはありません" : m.net > 0 ? `${partner}があなたに ${formatYen(m.net)} 返す` : `あなたが${partner}に ${formatYen(-m.net)} 返す`}
            </p>
            <dl className="mb-3 grid grid-cols-2 gap-2 text-sm text-muted">
              <div><dt>{partner}の未支払い</dt><dd className="text-text">{formatYen(m.owedToMe)}</dd></div>
              <div><dt>あなたの未支払い</dt><dd className="text-text">{formatYen(m.iOwe)}</dd></div>
            </dl>
            {m.items.length > 0 && (
              <ul className="mb-3 flex flex-col gap-1 text-sm">
                {m.items.map((i) => (
                  <li key={i.id}>
                    <Link href={`/money/${i.id}`} className="flex min-h-11 items-center justify-between gap-2 border-b border-border">
                      <span className="min-w-0 truncate">{i.title}<span className="text-xs text-muted">（{i.debtorName}が支払う）</span></span>
                      <span className="shrink-0">{formatYen(i.remaining)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
        <Link href="/money" className="text-sm text-accent-strong underline">お金の一覧へ{m.openCount > 3 ? `（未精算 ${m.openCount}件）` : ""}</Link>
      </Card>

      <Card title="ポイカツ">
        <p className="mb-1 flex items-center gap-1.5 text-lg font-semibold"><img src="/gacha/ui/point.png" alt="" className="h-7 w-7 object-contain" />{data.points.balance.toLocaleString("ja-JP")}ポイント</p>
        <p className="mb-1 text-sm">
          {!data.points.hasGoal ? "今週の目標は、まだ決まっていません。" : data.points.todayCleared ? "今日はクリア済み ✓" : "今日はこれからクリア！"}
          <span className="text-muted">　連続 {data.points.streak} 日</span>
        </p>
        {data.points.partner && (
          <p className="mb-2 text-xs text-muted">
            <Who name={data.points.partner.nickname} size="xs" />：{data.points.partner.todayCleared ? "今日はクリア済み" : "今日はこれから"}・連続 {data.points.partner.streak} 日
          </p>
        )}
        <Link href="/points" className="text-sm text-accent-strong underline">ポイカツへ</Link>
      </Card>

      <Card title="生理の予定">
        {c.inProgressSince && <p className="mb-2 text-sm font-medium">{md(c.inProgressSince)}から生理の記録が続いています。</p>}
        {c.status === "none" ? (
          <p className="text-sm">記録がまだ足りないため、予測は表示していません。</p>
        ) : (
          <>
            {c.status === "reference" && <p className="mb-2 inline-block rounded-full bg-accent-soft px-3 py-1 text-xs">参考値（記録が少ない）</p>}
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              <dt className="text-muted">次の生理予定日{q}</dt><dd>{c.nextStart ? dayLabel(c.nextStart) : "—"}</dd>
              <dt className="text-muted">排卵予定日の目安{q}</dt><dd>{c.ovulation ? dayLabel(c.ovulation) : "—"}</dd>
              <dt className="text-muted">妊娠しやすい時期の目安{q}</dt><dd>{c.fertile ? `${md(c.fertile.from)}〜${md(c.fertile.to)}` : "—"}</dd>
            </dl>
            {c.overdueDays > 0 && <p className="mt-2 text-sm font-medium">予定日を{c.overdueDays}日過ぎています。</p>}
            {c.uncertain && (
              <details className="mt-2 text-sm">
                <summary className="min-h-11 cursor-pointer py-2 text-accent-strong">「？」の理由を見る</summary>
                <ul className="ml-4 list-disc">{c.uncertainReasons.map((r) => <li key={r}>{r}</li>)}</ul>
              </details>
            )}
          </>
        )}
        <p className="mt-3 rounded-xl bg-accent-soft/60 px-3 py-2 text-xs leading-relaxed">{DISCLAIMER}</p>
        <p className="mt-3 text-sm"><Link href="/cycle" className="text-accent-strong underline">{data.canEditCycle ? "生理の記録と予測へ" : "生理の記録と予測を見る（閲覧のみ）"}</Link></p>
      </Card>

      <Card title="ほしいもの">
        <div className="grid grid-cols-2 gap-3 text-sm">
          {([["あなた", data.wishes.mine], [`${partner}`, data.wishes.partner]] as const).map(([label, w]) => (
            <div key={label}>
              <p className="text-muted">{label === "あなた" ? <Who name={data.me.nickname} size="xs" /> : <Who name={label} size="xs" />}の未購入</p>
              <p className="mb-1 text-base font-semibold">{w.openCount}件</p>
              {w.top.length > 0 && <p className="mb-1 text-xs text-muted">ほしい度が高いもの</p>}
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
        <p className="mt-3 text-sm"><Link href="/wishes" className="text-accent-strong underline">ほしいものへ</Link></p>
      </Card>
    </div>
  );
}
