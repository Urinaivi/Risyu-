"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Card, Modal } from "@/components/ui";
import { callApi } from "@/lib/api-client";

export type LoginResult = { granted: boolean; streak: number; best: number; tickets: number; bonus: number; milestone: number; balance: number };

/** アプリを開いたとき、今日のログインボーナスを受け取り、受け取れたらお知らせを出す（同じ日は2回目から何も出ない） */
export function LoginBonus({ onDone }: { onDone?: () => void }) {
  const [r, setR] = useState<LoginResult | null>(null);
  useEffect(() => {
    let alive = true;
    callApi<LoginResult>("POST", "/api/gacha/login", {}).then((x) => { if (alive && x.ok && x.data.granted) setR(x.data); if (alive) onDone?.(); });
    return () => { alive = false; };
  }, [onDone]);
  return (
    <Modal open={r !== null} onClose={() => setR(null)} title="LOGIN BONUS!">
      {r && (
        <div className="relative flex flex-col items-center gap-3 overflow-hidden py-2 text-center">
          <span aria-hidden className="gacha-spark absolute left-6 top-2 text-2xl">✨</span>
          <span aria-hidden className="gacha-spark absolute right-8 top-6 text-xl" style={{ animationDelay: ".6s" }}>💖</span>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/gacha/gift.png" alt="" width={96} height={92} className="gacha-pop" />
          <p className="text-lg font-bold text-primary">ログインボーナス GET！</p>
          <p className="text-3xl font-bold text-accent-strong">＋{(r.tickets + r.bonus).toLocaleString("ja-JP")} チケット</p>
          {r.bonus > 0 && <p className="text-sm text-muted">{r.milestone}日連続の記念ボーナス ＋{r.bonus.toLocaleString("ja-JP")} を含みます</p>}
          <p className="rounded-full bg-accent-soft px-4 py-1 text-sm font-bold">🔥 {r.streak}日連続ログイン中！</p>
        </div>
      )}
    </Modal>
  );
}

/** ホームのガチャのカード：チケットと連続ログイン日数。ログインボーナスの受け取りもここで行う */
export function GachaHomeCard() {
  const [d, setD] = useState<{ tickets: number; streak: number; quests: { claimed: boolean; done: boolean }[] } | null>(null);
  const load = useCallback(() => { callApi<NonNullable<typeof d>>("GET", "/api/gacha/home").then((x) => { if (x.ok) setD(x.data); }); }, []);
  const ready = d ? d.quests.filter((q) => q.done && !q.claimed).length : 0;
  return (
    <>
      <LoginBonus onDone={load} />
      {d && (
        <Card title="ガチャ">
          <p className="mb-1 text-lg font-semibold">🎟️ {d.tickets.toLocaleString("ja-JP")} チケット</p>
          <p className="mb-2 text-sm text-muted">{d.streak > 0 ? `🔥 ${d.streak}日連続ログイン中！` : "今日からスタート！"}{ready > 0 ? `　受け取れるクエスト ${ready}件` : ""}</p>
          <Link href="/gacha" className="text-sm text-accent-strong underline">ガチャへ</Link>
        </Card>
      )}
    </>
  );
}
