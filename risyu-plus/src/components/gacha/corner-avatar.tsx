"use client";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { Actor, useActor } from "./actor";
import { RescueBanner, useAvatars, useRescue } from "./avatar-data";
import { canPeek, canRoam, screenOf } from "@/lib/gacha/behavior";
import type { Layer } from "@/lib/gacha/avatar";

const HIDDEN = ["/home", "/gacha/dress", "/gacha/admin", "/gacha/exchange"];

/** ホーム以外の画面にいる、自分のアバター。
 *  動きの段階が低いうちは、ページの最後に専用の場所を取って置く（文字やボタンに重ならない）。
 *  段階が上がると、画面の右端から顔をのぞかせたり、ナビの上を歩きまわったりする（アバターの上以外は、触っても通りぬける） */
export function CornerAvatar() {
  const path = usePathname();
  const hidden = HIDDEN.some((p) => path === p || path.startsWith(p + "/"));
  const { data, load } = useAvatars();
  useEffect(() => { if (!hidden) void load(); }, [path, hidden, load]);
  if (hidden || !data) return null;
  const me = data.avatars.find((a) => a.isMe);
  if (!me) return null;
  return <Inner key={me.userId} layers={me.layers} tier={me.motion ?? 0} rescue={me.rescue} screen={screenOf(path)} reload={load} />;
}

function Inner({
  layers,
  tier,
  rescue: r0,
  screen,
  reload,
}: {
  layers: Layer[];
  tier: number;
  rescue: { strokes: number; target: number } | null | undefined;
  screen: ReturnType<typeof screenOf>;
  reload: () => void;
}) {
  const { rescue, restored, report } = useRescue(r0, reload);
  const roam = canRoam(tier);
  const fixed = canPeek(tier);
  const actor = useActor({ tier, screen, startX: roam ? 0.8 : 1, roam, onStrokes: (n) => void report(n) });
  const peeking = !roam && fixed && (actor.action === "peek" || actor.action === "sit");
  const banner = <RescueBanner rescue={rescue} restored={restored} />;
  if (!fixed) {
    return (
      <div data-testid="corner-avatar" data-mode="flow" className="mt-4">
        {banner}
        <div className="relative w-full" style={{ height: 96 + 8 }}>
          <Actor layers={layers} scale={1} label="あなたのアバター" actor={actor} tier={tier} />
        </div>
      </div>
    );
  }
  return (
    <>
      {(rescue || restored !== null) && <div className="mt-4">{banner}</div>}
      <div data-testid="corner-avatar" data-mode={roam ? "roam" : "peek"} aria-live="off"
        className="pointer-events-none fixed inset-x-0 z-10 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] sm:bottom-4"
        style={{ height: 96 + 8 }}>
        <div className="relative mx-auto h-full w-full max-w-2xl">
          <Actor layers={layers} scale={1} label="あなたのアバター" actor={actor} tier={tier} shift={roam ? 0 : peeking ? 8 : 60} />
        </div>
      </div>
    </>
  );
}