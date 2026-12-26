/* eslint-disable @next/next/no-img-element */
"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Button, ErrorText } from "@/components/ui";
import { callApi } from "@/lib/api-client";
import { playSfx } from "@/lib/sfx";
import { renderResultImage } from "@/lib/gacha/result-image";
import { GiftReveal } from "./gift-reveal";
import { RARITIES } from "@/lib/gacha/engine";
import { PartImg, RARITY_STYLE, useGachaHome, type Result } from "./gacha-shared";

/** ガチャ中画面：引く前の確認 → 1つずつ出る演出 → 結果の一覧。再読み込みしても、勝手には引かない */
export function PlayView({ themeId, count }: { themeId: string; count: 1 | 10 }) {
  const { data, error: homeErr, load } = useGachaHome();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [step, setStep] = useState(0);
  const [all, setAll] = useState(false);
  const [intro, setIntro] = useState(false);   // ギフトボックスの演出中
  const requestId = useRef<string | null>(null);
  const theme = data?.themes.find((t) => t.id === themeId);
  const back = `/gacha/draw/${themeId}`;
  const curRarity = result?.pulls[step]?.rarity;
  useEffect(() => {
    if (!curRarity || intro) return;
    const t = setTimeout(() => playSfx(curRarity === "SECRET" ? "secret" : curRarity === "SSR" ? "ssr" : curRarity === "SR" ? "rare" : "ok"), 250);
    return () => clearTimeout(t);
  }, [curRarity, step, result, intro]);

  async function doDraw() {
    if (!theme) return;
    setBusy(true); setError(null);
    requestId.current ??= crypto.randomUUID();   // 通信が切れて押し直しても、同じ番号なので二重に消費しない
    const r = await callApi<Result>("POST", "/api/gacha/draw", { themeId, count, requestId: requestId.current });
    setBusy(false);
    if (!r.ok) { if (r.status !== 0) requestId.current = null; setError(r.message); return; }
    requestId.current = null;
    // 結果の画像を作って、アルバムに自動で保存する（失敗しても、ガチャの結果には影響しない）
    void (async () => {
      try {
        const img = await renderResultImage(theme.name, r.data.pulls);
        await callApi("POST", "/api/gacha/albums", { ...img, meta: { themeName: theme.name, count: r.data.count, at: new Date().toISOString() } });
      } catch { /* アルバムに保存できなくても続ける */ }
    })();
    playSfx("draw");
    setStep(0); setAll(false); setResult(r.data); setIntro(true);
    void load();
  }

  if (!data) return homeErr ? <ErrorText message={homeErr} /> : <p className="py-10 text-center text-sm text-muted">読み込み中…</p>;
  if (!theme) return <div className="flex flex-col gap-3"><Link href="/gacha/draw" className="text-sm text-accent-strong underline">← ガチャ一覧へ</Link><p className="py-6 text-center text-sm text-muted">このガチャは見つかりません</p></div>;
  const cost = count === 10 ? data.prices.ten : data.prices.single;
  const cur = result?.pulls[step];

  // 演出は、引いた中でいちばんレアなものに合わせる（10連でも1回だけ）
  const best = result ? result.pulls.reduce((m, p) => (RARITIES.indexOf(p.rarity) > RARITIES.indexOf(m) ? p.rarity : m), result.pulls[0].rarity) : null;

  return (
    <div className="flex min-h-[70vh] flex-col items-center justify-center gap-4 text-center">
      {result && intro && best && <GiftReveal rarity={best} onDone={() => setIntro(false)} />}
      <ErrorText message={error} />
      {!result && (
        <>
          <p className="text-sm font-bold text-muted">{theme.name}</p>
          <img src="/gacha/ui/gachapon.png" alt="" className="h-40 w-40 object-contain" />
          <p className="text-xl font-extrabold text-primary">{count === 10 ? "10連" : "1回"}ガチャ</p>
          <p className="text-sm">チケット <b>{cost}</b> 枚を使います（いま {data.tickets.toLocaleString("ja-JP")} 枚）</p>
          <div className="grid w-full max-w-xs grid-cols-2 gap-2">
            <Link href={back} className="flex min-h-12 items-center justify-center rounded-full border border-border bg-surface text-sm font-bold">やめる</Link>
            <Button onClick={doDraw} busy={busy} disabled={data.tickets < cost || theme.ended}>引く</Button>
          </div>
          {data.tickets < cost && <p className="text-xs text-danger">チケットがたりません</p>}
        </>
      )}
      {result && !all && cur && (
        <div className="flex w-full max-w-sm flex-col items-center gap-3">
          <div key={step} className={`gacha-pop flex w-full flex-col items-center gap-2 rounded-3xl border-2 p-8 ${RARITY_STYLE[cur.rarity].box}`}>
            <p className={`text-sm font-bold tracking-widest ${RARITY_STYLE[cur.rarity].text}`}>{cur.rarity === "SECRET" ? "✨ SECRET ✨" : cur.rarity === "SSR" ? "⭐ SSR ⭐" : RARITY_STYLE[cur.rarity].label}</p>
            <PartImg src={cur.imagePath} size={160} />
            <p className="text-base font-bold">{cur.name}</p>
            <p className="text-xs text-muted">{cur.isNew ? "NEW!" : "ダブり（所持数が増えました）"}{cur.guarantee === "pity" ? "（SSR確定）" : ""}</p>
          </div>
          <p className="text-xs text-muted">{step + 1} / {result.pulls.length}</p>
          <div className="grid w-full grid-cols-2 gap-2">
            <Button variant="ghost" onClick={() => setAll(true)}>スキップ</Button>
            <Button onClick={() => (step + 1 >= result.pulls.length ? setAll(true) : setStep(step + 1))}>{step + 1 >= result.pulls.length ? "結果を見る" : "つぎへ"}</Button>
          </div>
        </div>
      )}
      {result && all && (
        <div className="flex w-full max-w-sm flex-col gap-3">
          <h2 className="text-lg font-bold text-primary">ガチャ結果</h2>
          <ul className={`grid gap-2 ${result.pulls.length > 1 ? "grid-cols-2" : "grid-cols-1"}`}>
            {result.pulls.map((p, i) => (
              <li key={i} className={`flex flex-col items-center gap-1 rounded-2xl border-2 p-2 text-center ${RARITY_STYLE[p.rarity].box}`}>
                <span className={`text-xs font-bold ${RARITY_STYLE[p.rarity].text}`}>{p.rarity}{p.isNew ? "  NEW" : ""}</span>
                <PartImg src={p.imagePath} size={56} />
                <span className="text-xs">{p.name}</span>
              </li>
            ))}
          </ul>
          <p className="text-sm">のこりチケット <b>{result.balance.toLocaleString("ja-JP")}</b></p>
          <div className="grid grid-cols-2 gap-2">
            <Link href={back} className="flex min-h-12 items-center justify-center rounded-full border border-border bg-surface text-sm font-bold">詳細へ戻る</Link>
            <Button onClick={() => { setResult(null); setAll(false); setStep(0); }} disabled={result.balance < cost}>もう一度</Button>
          </div>
        </div>
      )}
    </div>
  );
}
