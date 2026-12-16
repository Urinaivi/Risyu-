"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { callApi } from "@/lib/api-client";
import { LoginBonus } from "./login-bonus";
import { Card } from "@/components/ui";
import { Actor, useActor, type Cue } from "./actor";
import { RescueBanner, useAvatars, useRescue } from "./avatar-data";
import { canRoam, nextDelayMs } from "@/lib/gacha/behavior";

type Home = { tickets: number; streak: number; quests: { claimed: boolean; done: boolean }[] };

/** 二人の舞台：自分のアバターは自分の動きの段階で、相手のアバターは「見ている人の段階」で動く（相手の連続日数は、動きから分からない） */
function Stage({ me, partner, tier, onStrokes }: { me: string[]; partner: string[] | null; tier: number; onStrokes: (n: number) => void }) {
  const roam = canRoam(tier);
  const [cueMe, setCueMe] = useState<Cue>();
  const [cueP, setCueP] = useState<Cue>();
  const a = useActor({ tier, screen: "home", startX: 0.25, roam, cue: cueMe, onStrokes });
  const b = useActor({ tier, screen: "home", startX: 0.75, roam, cue: cueP });
  // 二人のやりとり：手を振る・見つめあう・寄りそう（その場）。段階が高いと、近づく・追いかける・いっしょに遊ぶ
  useEffect(() => {
    if (tier < 2 || !partner) return;
    let t: ReturnType<typeof setTimeout>;
    let n = 0;
    const loop = () => {
      t = setTimeout(() => {
        if (!document.hidden) {
          n += 1;
          const kinds = roam ? ["wave", "gaze", "snuggle", "near", "chase", "play"] : ["wave", "gaze", "snuggle"];
          const k = kinds[Math.floor(Math.random() * kinds.length)];
          if (k === "wave") { setCueMe({ n, action: "wave" }); setCueP({ n, action: "wave" }); }
          else if (k === "gaze") { setCueMe({ n, action: "look" }); setCueP({ n, action: "look" }); }
          else if (k === "snuggle") { setCueMe({ n, action: "sparkle" }); setCueP({ n, action: "sparkle" }); }
          else if (k === "near") { setCueMe({ n, action: "walk", x: 0.4 }); setCueP({ n, action: "walk", x: 0.6 }); }
          else if (k === "chase") { setCueP({ n, action: "walk", x: 0.1 }); setTimeout(() => setCueMe({ n: n + 1000, action: "walk", x: 0.1 }), 1500); }
          else { setCueMe({ n, action: "dance" }); setCueP({ n, action: "dance" }); }
        }
        loop();
      }, nextDelayMs(Math.random) + 20_000);
    };
    loop();
    return () => clearTimeout(t);
  }, [tier, roam, partner]);
  return (
    <div className="relative mx-auto mb-1 w-full" style={{ height: 96 * 1.5 + 8 }}>
      <Actor layers={me} scale={1.5} label="あなたのアバター" actor={a} tier={tier} />
      {partner && <Actor layers={partner} scale={1.5} label="相手のアバター" actor={b} tier={tier} />}
    </div>
  );
}

/** ホームのガチャのカード：二人のアバター・連続ログイン・チケット・お知らせ。ログインボーナスの受け取りもここで行う */
export function GachaHomeCard() {
  const { data, load: loadAvatars } = useAvatars(20_000);   // 相手の着せ替えは、20秒ごとに反映
  const [home, setHome] = useState<Home | null>(null);
  const loadHome = useCallback(async () => {
    const h = await callApi<Home>("GET", "/api/gacha/home");
    if (h.ok) setHome(h.data);
  }, []);
  const load = useCallback(async () => { await Promise.all([loadAvatars(), loadHome()]); }, [loadAvatars, loadHome]);
  const meA = data?.avatars.find((x) => x.isMe);
  const pA = data?.avatars.find((x) => !x.isMe);
  const tier = meA?.motion ?? 0;
  const { rescue, restored, report } = useRescue(meA?.rescue, load);
  const ready = home ? home.quests.filter((q) => q.done && !q.claimed).length : 0;
  return (
    <>
      <LoginBonus onDone={load} />
      {data && home && meA && (
        <Card title="ガチャ">
          <RescueBanner rescue={rescue} restored={restored} />
          <Stage me={meA.layers} partner={pA?.layers ?? null} tier={tier} onStrokes={(n) => void report(n)} />
          <div className="mb-3 flex justify-around">
            {[meA, pA].filter((a): a is NonNullable<typeof a> => !!a).map((a) => (
              <div key={a.userId} className="flex flex-col items-center gap-0.5 text-center">
                <p className="text-sm font-bold">{a.avatarName ?? a.nickname}</p>
                <p className="text-xs text-muted">{a.streak > 0 ? `🔥 ${a.streak}日連続` : "—"}</p>
              </div>
            ))}
          </div>
          {data.secrets.map((s) => (
            <p key={s.at + s.nickname} className="mb-2 rounded-2xl bg-accent-soft px-3 py-2 text-sm font-bold">✨ {s.nickname}さんが SECRET「{s.partName}」をゲット！</p>
          ))}
          {data.incomingExchanges > 0 && (
            <Link href="/gacha/exchange" className="mb-2 block rounded-2xl bg-accent-soft px-3 py-2 text-sm font-bold">🎁 パーツ交換のお願いが {data.incomingExchanges}件 届いています</Link>
          )}
          <p className="mb-1 text-lg font-semibold">🎟️ {home.tickets.toLocaleString("ja-JP")} チケット</p>
          {ready > 0 && <p className="mb-1 text-sm text-muted">受け取れるクエスト {ready}件</p>}
          <Link href="/gacha" className="text-sm text-accent-strong underline">ガチャへ</Link>
        </Card>
      )}
    </>
  );
}
