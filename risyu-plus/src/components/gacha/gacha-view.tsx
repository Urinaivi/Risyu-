/* eslint-disable @next/next/no-img-element */
"use client";
import Link from "next/link";
import { useState } from "react";
import { Button, Card, ErrorText, Modal } from "@/components/ui";
import { callApi } from "@/lib/api-client";
import { LoginBonus } from "./login-bonus";
import { PartImg, RARITY_STYLE, jstDateTime, remaining, useGachaHome, type Hist } from "./gacha-shared";

/** ガチャ一覧画面：チケット・イベントのプレゼント・テーマの一覧。テーマを選ぶと詳細画面へ */
export function GachaView() {
  const { data, error, load, setError } = useGachaHome(false);
  const [tab, setTab] = useState<"event" | "permanent">("event");
  const [showEnded, setShowEnded] = useState(false);
  const [history, setHistory] = useState<Hist[] | null>(null);

  async function openHistory() {
    const r = await callApi<{ history: Hist[] }>("GET", "/api/gacha/history");
    if (r.ok) setHistory(r.data.history); else setError(r.message);
  }

  // 最初に、今日のログインボーナスを受け取ってから、画面の中身を読み込む
  if (!data) return <div className="flex flex-col gap-4"><LoginBonus onDone={load} />{error ? <ErrorText message={error} /> : <p className="py-10 text-center text-sm text-muted">読み込み中…</p>}</div>;
  const themes = data.themes.filter((t) => t.kind === tab && (showEnded ? t.ended : !t.ended));

  return (
    <div className="flex flex-col gap-4">
      <LoginBonus onDone={load} />
      <ErrorText message={error} />
      <Card>
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <img src="/gacha/ui/ticket.png" alt="" width={48} height={26} className="h-[26px] w-12 object-contain" />
            <div>
              <p className="text-xs text-muted">ガチャチケット</p>
              <p className="text-2xl font-bold text-primary">{data.tickets.toLocaleString("ja-JP")}</p>
            </div>
          </div>
          {data.streak > 0 && <p className="rounded-full bg-accent-soft px-3 py-1 text-sm font-bold">🔥 {data.streak}日連続</p>}
        </div>
        <div className="mt-3">
          <div className="flex justify-between text-xs text-muted"><span>SSR確定まで</span><span>あと{data.pityLimit - data.pity}回</span></div>
          <div className="mt-1 h-2 overflow-hidden rounded-full bg-accent-soft"><div className="h-full rounded-full bg-accent" style={{ width: `${data.pity}%` }} /></div>
        </div>
      </Card>

      <Link href="/gacha" className="text-sm text-accent-strong underline">← ガチャのトップへ</Link>
      {data.events.map((e) => (
        <Card key={e.id}>
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-bold">🎁 {e.name}のプレゼント（＋{e.tickets.toLocaleString("ja-JP")}）</p>
            <button type="button" className="btn btn-sm rounded-full bg-accent px-3 py-1 text-xs font-bold text-white" onClick={async () => { const r = await callApi("POST", `/api/gacha/events/${e.id}/claim`, {}); if (!r.ok) setError(r.message); void load(); }}>受け取る</button>
          </div>
        </Card>
      ))}

      <div role="tablist" className="grid grid-cols-2 gap-2 rounded-full bg-accent-soft p-1">
        {(["event", "permanent"] as const).map((k) => (
          <button key={k} role="tab" aria-selected={tab === k} type="button" onClick={() => setTab(k)}
            className={`min-h-11 rounded-full text-sm font-bold ${tab === k ? "bg-surface text-primary shadow-sm" : "text-muted"}`}>{k === "event" ? "イベント" : "常設"}</button>
        ))}
      </div>

      {themes.length === 0 && <p className="py-6 text-center text-sm text-muted">{showEnded ? "終了したガチャはありません" : "いま開催中のガチャはありません"}</p>}
      {themes.map((t) => (
        <Link key={t.id} href={`/gacha/draw/${t.id}`} className="block rounded-3xl active:translate-y-px" aria-label={`${t.name}の詳細を見る`}>
          <Card>
            {t.imagePath && <img src={t.imagePath} alt="" className="mb-2 max-h-40 w-full rounded-2xl object-cover" />}
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-primary">{t.name}</h2>
                {t.description && <p className="text-xs text-muted">{t.description}</p>}
              </div>
              <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-bold ${t.ended ? "bg-border text-muted" : "bg-accent-soft text-accent-strong"}`}>{t.ended ? "終了" : remaining(t.endsAt)}</span>
            </div>
            <p className="mt-2 text-sm font-bold">{t.total ? Math.floor((t.owned / t.total) * 100) : 0}％ COMPLETE <span className="text-xs font-normal text-muted">（{t.owned}/{t.total}）</span></p>
            <p className="mt-1 text-right text-xs font-bold text-accent-strong">くわしく見る ＞</p>
          </Card>
        </Link>
      ))}
      <div className="flex gap-2">
        <Button variant="ghost" onClick={() => setShowEnded((v) => !v)}>{showEnded ? "開催中に戻る" : "終了したガチャ"}</Button>
        <Button variant="ghost" onClick={openHistory}>ガチャ履歴</Button>
      </div>

      <Modal open={history !== null} onClose={() => setHistory(null)} title="ガチャ履歴（直近100回）">
        {history && (history.length === 0 ? <p className="text-sm text-muted">まだ引いていません</p> : (
          <ul className="flex flex-col divide-y divide-border">
            {history.map((h, i) => (
              <li key={i} className="flex items-center gap-2 py-2 text-sm">
                <PartImg src={h.imagePath} size={32} />
                <div className="min-w-0 flex-1">
                  <p className="truncate"><b className={RARITY_STYLE[h.rarity].text}>{h.rarity}</b> {h.partName}{h.guarantee !== "none" && <span className="ml-1 text-xs text-muted">{h.guarantee === "pity" ? "SSR確定" : "R以上確定"}</span>}</p>
                  <p className="text-xs text-muted">{jstDateTime(h.at)}・{h.themeName}</p>
                </div>
              </li>
            ))}
          </ul>
        ))}
      </Modal>
    </div>
  );
}
