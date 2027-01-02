"use client";
/* eslint-disable @next/next/no-img-element */
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { callApi } from "@/lib/api-client";
import { type Layer } from "@/lib/gacha/avatar";
import { LoginBonus } from "./login-bonus";
import { takeMood } from "@/lib/gacha/mood";
import { showTicketGet } from "@/lib/gacha/ticket-popup";
import { Actor, BODY_W, FOOT_GAP, useActor, type Cue } from "./actor";
import { QuestsCard, type QuestItem } from "./quests-card";
import { RescueBanner, useAvatars, useRescue, type AvatarInfo } from "./avatar-data";
import { canRoam, nextDelayMs } from "@/lib/gacha/behavior";
import { RedDot, useBadges, type Badges } from "./badges";

type Home = { tickets: number; streak: number; isAdmin?: boolean; events: { id: string; name: string; tickets: number }[]; quests: QuestItem[]; allBonusGranted: boolean };

/** チケットの表示（ガチャ画面のプロトタイプと同じ、角の丸い札） */
export function TicketPill({ n }: { n: number }) {
  return (
    <div className="flex items-center gap-2 rounded-full border-2 border-[#f4a9c6] bg-white px-4 py-1.5 shadow-[0_3px_0_#f4a9c6]">
      <img src="/gacha/ui/ticket.png" alt="" width={32} height={17} className="h-[17px] w-8 object-contain" />
      <span className="text-lg font-extrabold text-[#c4467a]">{n.toLocaleString("ja-JP")}</span>
      <span className="text-[10px] font-bold text-[#c4467a]">チケット</span>
    </div>
  );
}

/** 二人の舞台：自分のアバターは自分の動きの段階で、相手のアバターは「見ている人の段階」で動く（相手の連続日数は、動きから分からない） */
type Face = { layers: Layer[]; faces?: AvatarInfo["faces"] };
/** 二人が、お互いのほうへ体を向ける角度（正面の絵を、少し斜めにして向かい合って見せる） */
const TURN = 28;

export function Stage({ me, partner, tier, scale: wantScale, sad = false, onStrokes }: { me: Face; partner: Face | null; tier: number; scale: number; sad?: boolean; onStrokes: (n: number) => void }) {
  const roam = canRoam(tier);
  // 舞台のはばに合わせて、二人が重ならない大きさにする（スマホでは少し小さくなる）
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(318);
  useEffect(() => {
    const el = box.current; if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el); setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  const GAP = 6;
  const scale = partner ? Math.min(wantScale, Math.max(0.8, (width - GAP * 2) / (2 * BODY_W))) : wantScale;
  const bw = BODY_W * scale;
  const minSep = Math.min(0.95, (bw + GAP) / Math.max(1, width - bw));   // 二人の間に必ず空ける距離（0〜1）
  const [cueMe, setCueMe] = useState<Cue>();
  const [cueP, setCueP] = useState<Cue>();
  const a = useActor({ tier, screen: "home", startX: Math.min(1, 0.5 + minSep / 2), startFace: -1, roam, cue: cueMe, onStrokes, sad, bound: () => [partner ? Math.min(1, b.xNow() + minSep) : 0, 1] });
  const b = useActor({ tier, screen: "home", startX: Math.max(0, 0.5 - minSep / 2), startFace: 1, roam, cue: cueP, bound: () => [0, Math.max(0, a.xNow() - minSep)] });
  // 立ち止まっているときは、お互いに向かい合う（右にいる人は左向き、左にいる人は右向き）
  const minSepRef = useRef(minSep);
  useEffect(() => { minSepRef.current = minSep; });
  const { action: aAct, x: aX, face: aFace, setFace: setAFace } = a;
  const { action: bAct, x: bX, face: bFace, setFace: setBFace } = b;
  useEffect(() => {
    if (!partner || aAct === "walk" || bAct === "walk") return;
    const aWant = aX >= bX ? -1 : 1, bWant = -aWant as 1 | -1;
    if (aFace !== aWant) setAFace(aWant);
    if (bFace !== bWant) setBFace(bWant);
  }, [partner, aAct, bAct, aX, bX, aFace, bFace, setAFace, setBFace]);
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
          else if (k === "near") { setCueMe({ n, action: "walk", x: 0.5 + minSepRef.current / 2 }); setCueP({ n, action: "walk", x: 0.5 - minSepRef.current / 2 }); }
          else if (k === "chase") { setCueP({ n, action: "walk", x: 0.9 }); setTimeout(() => setCueMe({ n: n + 1000, action: "walk", x: 0.9 }), 1500); }
          else { setCueMe({ n, action: "dance" }); setCueP({ n, action: "dance" }); }
        }
        loop();
      }, nextDelayMs(Math.random) + 20_000);
    };
    loop();
    return () => clearTimeout(t);
  }, [tier, roam, partner]);
  // うれしいことがあった直後は、にこにこ。ときどき、二人でにっこり見つめあう
  const aShow = a.show, bShow = b.show;
  useEffect(() => { const m = takeMood(); if (m) aShow(m, 3500); }, [aShow]);
  useEffect(() => {
    if (!partner) return;
    let t: ReturnType<typeof setTimeout>;
    const loop = () => { t = setTimeout(() => { if (!document.hidden) { aShow("nico", 2400); setTimeout(() => bShow("nico", 2400), 300); } loop(); }, 15_000 + Math.random() * 15_000); };
    loop();
    return () => clearTimeout(t);
  }, [partner, aShow, bShow]);
  const FLOOR = 30;   // 足の裏が、舞台の下から何pxの所に来るか
  return (
    <div className="relative overflow-hidden rounded-[1.75rem] border-[3px] border-accent bg-gradient-to-b from-surface via-accent-soft/40 to-accent-soft shadow-[0_4px_0_var(--accent)]">
      <div className="relative mx-auto w-full" style={{ height: FLOOR + 130 * scale }}>
        <span aria-hidden className="pointer-events-none absolute inset-x-[-10%] bottom-0 h-16 rounded-[50%] bg-surface/70" />
        <div ref={box} className="absolute inset-x-3 top-0"
          style={{ bottom: FLOOR - FOOT_GAP * scale }}
          onClick={(e) => {
            // 何もない所をタップすると、自分のアバターがそこへ歩く（歩ける段階のときだけ）
            if (e.target !== e.currentTarget || !roam) return;
            const r = e.currentTarget.getBoundingClientRect();
            if (r.width <= bw) return;
            a.perform("walk", (e.clientX - r.left - bw / 2) / (r.width - bw));
          }}>
          <Actor layers={me.layers} faces={me.faces} scale={scale} label="あなたのアバター" actor={a} tier={tier} turn={partner ? TURN : 0} />
          {partner && <Actor layers={partner.layers} faces={partner.faces} scale={scale} label="相手のアバター" actor={b} tier={tier} turn={TURN} />}
        </div>
      </div>
    </div>
  );
}

/** 画面で使う、ガチャの共通の読み込み（アバター・チケット・救済・お知らせ） */
export function useGachaRoom() {
  const { data, load: loadAvatars } = useAvatars(20_000);   // 相手の着せ替えは、20秒ごとに反映
  const [home, setHome] = useState<Home | null>(null);
  const loadHome = useCallback(async () => {
    const h = await callApi<Home>("GET", "/api/gacha/home");
    if (h.ok) setHome(h.data);
  }, []);
  const load = useCallback(async () => { await Promise.all([loadAvatars(), loadHome()]); }, [loadAvatars, loadHome]);
  const me = data?.avatars.find((x) => x.isMe);
  const partner = data?.avatars.find((x) => !x.isMe);
  const { rescue, restored, report } = useRescue(me?.rescue, load);
  // なでた回数は、「なでる」クエスト用に毎回記録し、救済中なら救済の回数にも足す
  const stroke = useCallback((n: number) => { void callApi("POST", "/api/gacha/strokes", { strokes: Math.min(100, Math.max(1, Math.round(n))) }); void report(n); }, [report]);
  return { data, home, me, partner, load, rescue, restored, report, stroke };
}

/** イベント・記念日・誕生日のプレゼント（今日受け取れるものだけ出る） */
function EventPresents({ events, onChanged }: { events: { id: string; name: string; tickets: number }[]; onChanged: () => void }) {
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  if (events.length === 0) return null;
  return (
    <>
      {events.map((e) => (
        <div key={e.id} className="flex items-center justify-between gap-2 rounded-2xl bg-accent-soft px-3 py-2">
          <p className="text-sm font-bold">🎁 {e.name}のプレゼント（＋{e.tickets.toLocaleString("ja-JP")}チケット）</p>
          <button type="button" disabled={busy === e.id} className="btn btn-sm shrink-0 rounded-full bg-accent px-3 py-1 text-xs font-bold text-white"
            onClick={async () => { setBusy(e.id); setErr(null); const r = await callApi<{ tickets: number }>("POST", `/api/gacha/events/${e.id}/claim`, {}); setBusy(null); if (!r.ok) setErr(r.message); else showTicketGet(r.data.tickets, `${e.name}のプレゼント`); onChanged(); }}>受け取る</button>
        </div>
      ))}
      {err && <p role="alert" className="text-sm text-danger">{err}</p>}
    </>
  );
}

function Notices({ data }: { data: NonNullable<ReturnType<typeof useGachaRoom>["data"]> }) {
  return (
    <>
      {data.secrets.map((s) => (
        <p key={s.at + s.nickname} className="rounded-2xl bg-accent-soft px-3 py-2 text-sm font-bold">✨ {s.nickname}さんが SECRET「{s.partName}」をゲット！</p>
      ))}
    </>
  );
}

/** ホームの一番上：ガチャの舞台。二人のアバター・名前・連続ログイン・チケット。ログインボーナスの受け取りもここで行う */
export function GachaHomeCard() {
  const r = useGachaRoom();
  const { data, home, me, partner, load } = r;
  const tier = me?.motion ?? 0;
  const ready = home ? home.quests.filter((q) => q.done && !q.claimed).length : 0;
  return (
    <>
      <LoginBonus onDone={load} />
      {home && <EventPresents events={home.events} onChanged={load} />}
      {data && home && me && (
        <section aria-label="ガチャ" className="flex flex-col gap-2">
          <RescueBanner rescue={r.rescue} restored={r.restored} />
          <Stage me={me} partner={partner ?? null} sad={!!r.rescue} tier={tier} scale={1.5} onStrokes={r.stroke} />
          <div className="flex justify-around text-center">
            {[partner, me].filter((a): a is NonNullable<typeof a> => !!a).map((a) => (
              <div key={a.userId}>
                <p className="text-sm font-bold">{a.avatarName ?? a.nickname}</p>
                <p className="text-xs text-muted">{a.streak > 0 ? `🔥 ${a.streak}日連続` : "—"}</p>
              </div>
            ))}
          </div>
          <div className="flex items-center justify-between">
            {ready > 0 ? <p className="text-sm text-muted">受け取れるクエスト {ready}件</p> : <span />}
            <Link href="/gacha" className="text-sm font-bold text-accent-strong underline">ガチャへ</Link>
          </div>
        </section>
      )}
    </>
  );
}

const MENU = [
  { href: "/gacha/draw", label: "ガチャ", icon: "gachapon" },
  { href: "/gacha/dress", label: "お着換え", icon: "dress" },
  { href: "/gacha/dex", label: "図鑑", icon: "book" },
  { href: "/gacha/album", label: "アルバム", icon: "photo" },
  { href: "/gacha/exchange", label: "交換", icon: "gift" },
  { href: "/gacha/sell", label: "アイテム売却", icon: "ticket" },
  { href: "/gacha/minigame", label: "ミニゲーム", icon: "clear" },
] as const;

/** ガチャのトップ（プロトタイプの画面）：ロゴ・チケット・二人の舞台・メニュー */
const BADGE_OF: Record<string, keyof Badges> = { "/gacha/draw": "draw", "/gacha/dress": "dress", "/gacha/dex": "dex", "/gacha/album": "album", "/gacha/exchange": "exchange", "/gacha/minigame": "minigame" };

export function GachaRoom() {
  const r = useGachaRoom();
  const badges = useBadges();
  const { data, home, me, partner, load } = r;
  const tier = me?.motion ?? 0;
  return (
    <div className="flex flex-col gap-4">
      <LoginBonus onDone={load} />
      <div className="flex items-center justify-between gap-2">
        <img src="/gacha/ui/logo-wide.png" alt="Risyu+ ガチャ" className="h-16 w-auto object-contain" />
        {home && <TicketPill n={home.tickets} />}
      </div>
      {data && me ? (
        <>
          <RescueBanner rescue={r.rescue} restored={r.restored} />
          <Stage me={me} partner={partner ?? null} sad={!!r.rescue} tier={tier} scale={1.5} onStrokes={r.stroke} />
          <div className="flex justify-around text-center">
            {[partner, me].filter((a): a is NonNullable<typeof a> => !!a).map((a) => (
              <div key={a.userId}>
                <p className="text-sm font-bold">{a.avatarName ?? a.nickname}</p>
                <p className="text-xs text-muted">{a.streak > 0 ? `🔥 ${a.streak}日連続` : "—"}</p>
              </div>
            ))}
          </div>
          <Notices data={data} />
          {home && <EventPresents events={home.events} onChanged={load} />}
        </>
      ) : <div className="h-64 rounded-[1.75rem] border-[3px] border-accent bg-surface/70" aria-busy />}
      {home && <QuestsCard quests={home.quests} allBonusGranted={home.allBonusGranted} onChanged={load} />}
      <div>
        <h2 className="mb-2 text-lg font-extrabold text-[#6b3a56]">メニュー</h2>
        <div className="grid grid-cols-2 gap-3">
          {MENU.map((m) => (
            <Link key={m.href} href={m.href} className="relative flex items-center gap-3 rounded-2xl border-2 border-[#f4a9c6] bg-white p-3 shadow-[0_3px_0_#f4a9c6] active:translate-y-px">
              {badges && BADGE_OF[m.href] && <RedDot n={badges[BADGE_OF[m.href]]} className="-right-2 -top-2" />}
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#f3ecfb]"><img src={`/gacha/ui/${m.icon}.png`} alt="" className="h-8 w-8 object-contain" /></span>
              <span className="text-sm font-extrabold text-[#6b3a56]">{m.label}</span>
            </Link>
          ))}
          {home?.isAdmin && (
            <Link href="/gacha/admin" className="col-span-2 flex items-center gap-3 rounded-2xl border-2 border-[#c9b4ea] bg-white p-3 shadow-[0_3px_0_#c9b4ea]">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#f3ecfb]"><img src="/gacha/ui/wand.png" alt="" className="h-8 w-8 object-contain" /></span>
              <span className="text-sm font-extrabold text-[#6b3a56]">管理者メニュー</span>
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}
