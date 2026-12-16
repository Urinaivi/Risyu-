/* eslint-disable @next/next/no-img-element */
"use client";
import { useCallback, useRef, useState } from "react";
import { Button, Card, ErrorText, Modal } from "@/components/ui";
import { callApi } from "@/lib/api-client";
import { renderResultImage } from "@/lib/gacha/result-image";
import { GACHA_LINKS } from "./avatar-stack";
import { LoginBonus } from "./login-bonus";
import Link from "next/link";

type Theme = { id: string; name: string; description: string | null; kind: "event" | "permanent"; imagePath: string | null; endsAt: string | null; open: boolean; ended: boolean; owned: number; total: number };
type Quest = { id: "points" | "draw" | "write"; label: string; done: boolean; claimed: boolean };
type HomeData = { isAdmin: boolean; events: { id: string; name: string; tickets: number }[]; tickets: number; pity: number; pityLimit: number; prices: { single: number; ten: number }; streak: number; themes: Theme[]; quests: Quest[]; allClaimed: boolean; allBonusGranted: boolean };
type Rarity = "N" | "R" | "SR" | "SSR" | "SECRET";
type Pull = { partId: string; name: string; rarity: Rarity; imagePath: string | null; isNew: boolean; guarantee: string; refund: number };
type Result = { count: 1 | 10; cost: number; refund: number; pulls: Pull[]; balance: number };
type Hist = { at: string; themeName: string; partName: string; rarity: Rarity; guarantee: string; imagePath: string | null };

const RARITY_STYLE: Record<Rarity, { label: string; box: string; text: string }> = {
  N: { label: "N", box: "bg-surface border-border", text: "text-muted" },
  R: { label: "R", box: "bg-sky-50 border-sky-300 dark:bg-sky-950", text: "text-sky-600" },
  SR: { label: "SR", box: "bg-fuchsia-50 border-fuchsia-300 gacha-glow dark:bg-fuchsia-950", text: "text-fuchsia-600" },
  SSR: { label: "SSR", box: "bg-amber-50 border-amber-400 gacha-glow gacha-rainbow dark:bg-amber-950", text: "text-amber-600" },
  SECRET: { label: "SECRET", box: "bg-violet-100 border-violet-500 gacha-glow gacha-rainbow dark:bg-violet-950", text: "text-violet-600" },
};

function remaining(endsAt: string | null): string {
  if (!endsAt) return "開催中（常設）";
  const ms = new Date(endsAt).getTime() - Date.now();
  if (ms <= 0) return "終了しました";
  const d = Math.floor(ms / 86_400_000), h = Math.floor((ms % 86_400_000) / 3_600_000), m = Math.floor((ms % 3_600_000) / 60_000);
  return d > 0 ? `あと${d}日${h}時間` : h > 0 ? `あと${h}時間${m}分` : `あと${m}分`;
}
const jstDateTime = (iso: string) => new Date(iso).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

function PartImg({ src, size = 64 }: { src: string | null; size?: number }) {
  // 仮の絵は小さいので、にじませずにくっきり拡大する
  return src ? <img src={src} alt="" width={size} height={size} style={{ imageRendering: "pixelated", objectFit: "contain", width: size, height: size }} /> : <span style={{ width: size, height: size }} />;
}

export function GachaView() {
  const [data, setData] = useState<HomeData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"event" | "permanent">("event");
  const [showEnded, setShowEnded] = useState(false);
  const [ask, setAsk] = useState<{ theme: Theme; count: 1 | 10 } | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [step, setStep] = useState(0);
  const [all, setAll] = useState(false);
  const [history, setHistory] = useState<Hist[] | null>(null);
  const requestId = useRef<string | null>(null);

  const load = useCallback(async () => {
    const r = await callApi<HomeData>("GET", "/api/gacha/home");
    if (r.ok) setData(r.data); else setError(r.message);
  }, []);

  async function doDraw() {
    if (!ask) return;
    setBusy(true); setError(null);
    requestId.current ??= crypto.randomUUID();   // 通信が切れて押し直しても、同じ番号なので二重に消費しない
    const r = await callApi<Result>("POST", "/api/gacha/draw", { themeId: ask.theme.id, count: ask.count, requestId: requestId.current });
    setBusy(false);
    if (!r.ok) {
      if (r.status !== 0) requestId.current = null;   // 通信エラー以外は、新しい操作として扱う
      setError(r.message); if (r.status !== 0) setAsk(null);
      return;
    }
    requestId.current = null;
    // 結果の画像を作って、アルバムに自動で保存する（失敗しても、ガチャの結果には影響しない）
    void (async () => {
      try {
        const img = await renderResultImage(ask.theme.name, r.data.pulls);
        await callApi("POST", "/api/gacha/albums", { ...img, meta: { themeName: ask.theme.name, count: r.data.count, at: new Date().toISOString() } });
      } catch { /* アルバムに保存できなくても続ける */ }
    })();
    setAsk(null); setStep(0); setAll(false); setResult(r.data);
    void load();
  }

  async function claim(q: Quest["id"]) {
    const r = await callApi("POST", "/api/gacha/quests/claim", { quest: q });
    if (!r.ok) setError(r.message); else void load();
  }
  async function openHistory() {
    const r = await callApi<{ history: Hist[] }>("GET", "/api/gacha/history");
    if (r.ok) setHistory(r.data.history); else setError(r.message);
  }

  // 最初に、今日のログインボーナスを受け取ってから、画面の中身を読み込む
  if (!data) return <div className="flex flex-col gap-4"><LoginBonus onDone={load} />{error ? <ErrorText message={error} /> : <p className="py-10 text-center text-sm text-muted">読み込み中…</p>}</div>;
  const themes = data.themes.filter((t) => t.kind === tab && (showEnded ? t.ended : !t.ended));
  const cur = result?.pulls[step];

  return (
    <div className="flex flex-col gap-4">
      <LoginBonus onDone={load} />
      <ErrorText message={error} />
      <Card>
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <img src="/gacha/ticket.png" alt="" width={48} height={32} />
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

      <nav aria-label="ガチャのメニュー" className="grid grid-cols-4 gap-2">
        {GACHA_LINKS.map((l) => (
          <Link key={l.href} href={l.href} className="flex min-h-11 items-center justify-center rounded-full bg-accent-soft text-xs font-bold text-primary">{l.label}</Link>
        ))}
      </nav>

      {data.isAdmin && <Link href="/gacha/admin" className="text-center text-sm text-accent-strong underline">ガチャの管理（りなだけ）</Link>}
      {data.events.map((e) => (
        <Card key={e.id}>
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-bold">🎁 {e.name}のプレゼント（＋{e.tickets.toLocaleString("ja-JP")}）</p>
            <button type="button" className="btn btn-sm rounded-full bg-accent px-3 py-1 text-xs font-bold text-white" onClick={async () => { const r = await callApi("POST", `/api/gacha/events/${e.id}/claim`, {}); if (!r.ok) setError(r.message); void load(); }}>受け取る</button>
          </div>
        </Card>
      ))}

      <Card title="今日のクエスト">
        <ul className="flex flex-col gap-2">
          {data.quests.map((q) => (
            <li key={q.id} className="flex items-center justify-between gap-2 text-sm">
              <span>{q.claimed ? "✅" : q.done ? "🎁" : "⬜"} {q.label}</span>
              {q.claimed ? <span className="text-xs text-muted">受け取り済み</span>
                : q.done ? <button type="button" className="btn btn-sm rounded-full bg-accent px-3 py-1 text-xs font-bold text-white" onClick={() => claim(q.id)}>受け取る</button>
                : <span className="text-xs text-muted">まだ</span>}
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-muted">{data.allBonusGranted ? "3つとも達成！ボーナスをもらいました" : "3つ全部受け取ると、追加ボーナスがもらえます"}</p>
      </Card>

      <div role="tablist" className="grid grid-cols-2 gap-2 rounded-full bg-accent-soft p-1">
        {(["event", "permanent"] as const).map((k) => (
          <button key={k} role="tab" aria-selected={tab === k} type="button" onClick={() => setTab(k)}
            className={`min-h-11 rounded-full text-sm font-bold ${tab === k ? "bg-surface text-primary shadow-sm" : "text-muted"}`}>{k === "event" ? "イベント" : "常設"}</button>
        ))}
      </div>

      {themes.length === 0 && <p className="py-6 text-center text-sm text-muted">{showEnded ? "終了したガチャはありません" : "いま開催中のガチャはありません"}</p>}
      {themes.map((t) => (
        <Card key={t.id}>
          {t.imagePath && <img src={t.imagePath} alt="" className="mb-2 max-h-40 w-full rounded-2xl object-cover" />}
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-primary">{t.name}</h2>
              {t.description && <p className="text-xs text-muted">{t.description}</p>}
            </div>
            <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-bold ${t.ended ? "bg-border text-muted" : "bg-accent-soft text-accent-strong"}`}>{t.ended ? "終了" : remaining(t.endsAt)}</span>
          </div>
          <p className="mt-2 text-sm font-bold">{t.total ? Math.floor((t.owned / t.total) * 100) : 0}％ COMPLETE <span className="text-xs font-normal text-muted">（{t.owned}/{t.total}）</span></p>
          {!t.ended && (
            <div className="mt-3 grid grid-cols-2 gap-2">
              <Button variant="ghost" onClick={() => setAsk({ theme: t, count: 1 })} disabled={data.tickets < data.prices.single}>1回 {data.prices.single}</Button>
              <Button onClick={() => setAsk({ theme: t, count: 10 })} disabled={data.tickets < data.prices.ten}>10連 {data.prices.ten}</Button>
            </div>
          )}
        </Card>
      ))}
      <div className="flex gap-2">
        <Button variant="ghost" onClick={() => setShowEnded((v) => !v)}>{showEnded ? "開催中に戻る" : "終了したガチャ"}</Button>
        <Button variant="ghost" onClick={openHistory}>ガチャ履歴</Button>
      </div>

      <Modal open={ask !== null} onClose={() => { if (!busy) setAsk(null); }} title={ask ? `${ask.theme.name}（${ask.count === 10 ? "10連" : "1回"}）` : ""}>
        <p className="mb-4 text-center text-base font-bold">ガチャを引きますか？</p>
        <div className="grid grid-cols-2 gap-2">
          <Button variant="ghost" onClick={() => setAsk(null)} disabled={busy}>やめる</Button>
          <Button onClick={doDraw} busy={busy}>引く</Button>
        </div>
      </Modal>

      <Modal open={result !== null} onClose={() => setResult(null)} title="ガチャ結果">
        {result && !all && cur && (
          <div className="flex flex-col items-center gap-3 text-center">
            <div key={step} className={`gacha-pop flex w-full flex-col items-center gap-2 rounded-3xl border-2 p-6 ${RARITY_STYLE[cur.rarity].box}`}>
              <p className={`text-sm font-bold tracking-widest ${RARITY_STYLE[cur.rarity].text}`}>{cur.rarity === "SECRET" ? "✨ SECRET ✨" : cur.rarity === "SSR" ? "⭐ SSR ⭐" : RARITY_STYLE[cur.rarity].label}</p>
              <PartImg src={cur.imagePath} size={128} />
              <p className="text-base font-bold">{cur.name}</p>
              <p className="text-xs text-muted">{cur.isNew ? "NEW!" : `ダブり → チケット＋${cur.refund}`}{cur.guarantee === "pity" ? "（SSR確定）" : ""}</p>
            </div>
            <p className="text-xs text-muted">{step + 1} / {result.pulls.length}</p>
            <div className="grid w-full grid-cols-2 gap-2">
              <Button variant="ghost" onClick={() => setAll(true)}>スキップ</Button>
              <Button onClick={() => (step + 1 >= result.pulls.length ? setAll(true) : setStep(step + 1))}>{step + 1 >= result.pulls.length ? "結果を見る" : "つぎへ"}</Button>
            </div>
          </div>
        )}
        {result && all && (
          <div className="flex flex-col gap-3">
            <ul className={`grid gap-2 ${result.pulls.length > 1 ? "grid-cols-2" : "grid-cols-1"}`}>
              {result.pulls.map((p, i) => (
                <li key={i} className={`flex flex-col items-center gap-1 rounded-2xl border-2 p-2 text-center ${RARITY_STYLE[p.rarity].box}`}>
                  <span className={`text-xs font-bold ${RARITY_STYLE[p.rarity].text}`}>{p.rarity}{p.isNew ? "  NEW" : ""}</span>
                  <PartImg src={p.imagePath} size={56} />
                  <span className="text-xs">{p.name}</span>
                </li>
              ))}
            </ul>
            <p className="text-center text-sm">のこりチケット <b>{result.balance.toLocaleString("ja-JP")}</b>{result.refund > 0 && <span className="text-xs text-muted">（ダブり返還 ＋{result.refund}）</span>}</p>
            <Button onClick={() => setResult(null)}>とじる</Button>
          </div>
        )}
      </Modal>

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
