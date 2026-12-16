"use client";
import Link from "next/link";
import { useCallback, useState } from "react";
import { callApi } from "@/lib/api-client";
import { AvatarStack } from "./avatar-stack";
import { LoginBonus } from "./login-bonus";
import { Card } from "@/components/ui";

type A = { userId: string; nickname: string; avatarName: string | null; streak: number; layers: string[]; isMe: boolean };
type Data = { avatars: A[]; incomingExchanges: number; secrets: { nickname: string; partName: string; at: string }[] };
type Home = { tickets: number; streak: number; quests: { claimed: boolean; done: boolean }[] };

/** ホームのガチャのカード：二人のアバター・連続ログイン・チケット・お知らせ。ログインボーナスの受け取りもここで行う */
export function GachaHomeCard() {
  const [d, setD] = useState<(Data & { home: Home }) | null>(null);
  const load = useCallback(async () => {
    const [a, h] = await Promise.all([callApi<Data>("GET", "/api/gacha/avatars"), callApi<Home>("GET", "/api/gacha/home")]);
    if (a.ok && h.ok) setD({ ...a.data, home: h.data });
  }, []);
  const ready = d ? d.home.quests.filter((q) => q.done && !q.claimed).length : 0;
  return (
    <>
      <LoginBonus onDone={load} />
      {d && (
        <Card title="ガチャ">
          <div className="mb-3 flex justify-around">
            {[...d.avatars].sort((x, y) => Number(y.isMe) - Number(x.isMe)).map((a) => (
              <div key={a.userId} className="flex flex-col items-center gap-1 text-center">
                <AvatarStack layers={a.layers} scale={1.5} label={`${a.nickname}のアバター`} />
                <p className="text-sm font-bold">{a.avatarName ?? a.nickname}</p>
                <p className="text-xs text-muted">{a.streak > 0 ? `🔥 ${a.streak}日連続` : "—"}</p>
              </div>
            ))}
          </div>
          {d.secrets.map((s) => (
            <p key={s.at + s.nickname} className="mb-2 rounded-2xl bg-accent-soft px-3 py-2 text-sm font-bold">✨ {s.nickname}さんが SECRET「{s.partName}」をゲット！</p>
          ))}
          {d.incomingExchanges > 0 && (
            <Link href="/gacha/exchange" className="mb-2 block rounded-2xl bg-accent-soft px-3 py-2 text-sm font-bold">🎁 パーツ交換のお願いが {d.incomingExchanges}件 届いています</Link>
          )}
          <p className="mb-1 text-lg font-semibold">🎟️ {d.home.tickets.toLocaleString("ja-JP")} チケット</p>
          {ready > 0 && <p className="mb-1 text-sm text-muted">受け取れるクエスト {ready}件</p>}
          <Link href="/gacha" className="text-sm text-accent-strong underline">ガチャへ</Link>
        </Card>
      )}
    </>
  );
}
