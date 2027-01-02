"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { callApi } from "@/lib/api-client";
import type { Grade } from "@/lib/gacha/barista";
import type { CustomerDexEntry } from "@/lib/gacha/barista-types";
import { Badge, SceneBox, Screen, Sprite } from "./barista-ui";
import { CustomerModal } from "./barista-user";

const GRADE_COL: Record<Grade, string> = { S: "#e0457b", A: "#e8590c", B: "#2f9e44", C: "#1c7ed6", D: "#868e96" };

/** お客様図鑑：来店したお客さんが、だんだん増えていく。タップで、いままでに分かった好みが見られる */
export function CustomerDex() {
  const [list, setList] = useState<CustomerDexEntry[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => { void callApi<CustomerDexEntry[]>("GET", "/api/gacha/barista/customers").then((r) => { if (r.ok) setList(r.data); else setErr(r.message); }); }, []);
  const met = list?.filter((c) => c.met).length ?? 0;
  return (
    <Screen>
      <SceneBox kind="cafe" dim={0.25} />
      <div className="absolute left-3 top-3 z-10 flex items-center gap-2">
        <Link href="/gacha/minigame/barista" aria-label="もどる" className="flex h-11 min-w-11 items-center justify-center rounded-2xl border-2 border-[#e8c9bb] bg-[#fff4ee]/95 px-3 text-lg font-extrabold shadow-[0_3px_0_#d9b4a4]">←</Link>
        <Badge>🐾 お客様図鑑</Badge>
        {list && <Badge>{met} / {list.length} 人</Badge>}
      </div>
      <div className="absolute inset-x-3 bottom-3 top-16 overflow-y-auto rounded-3xl border-2 border-[#e8c9bb] bg-[#fff4ee]/95 p-3">
        {err && <p role="alert" className="text-sm font-bold text-[#c0392b]">{err}</p>}
        {!list && !err && <p className="text-center font-extrabold">読み込み中…</p>}
        {list && (
          <ul className="grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-7">
            {list.map((c) => (
              <li key={c.id}>
                <button type="button" disabled={!c.met} onClick={() => setOpen(c.id)} aria-label={c.met ? `${c.name}さんの詳しい情報` : "まだ会っていないお客さん"}
                  className={`flex w-full flex-col items-center gap-0.5 rounded-2xl border-2 p-1.5 text-center ${c.met ? "border-[#ecd5c9] bg-white/85 active:scale-95" : "border-[#ecd5c9] bg-[#f1e6df]"}`}>
                  <span className="relative h-16 w-16 overflow-hidden rounded-full border-2 border-[#e8c9bb] bg-[#fde9e2]">
                    <Sprite n={c.sprite} name="" className="absolute left-1/2 top-[6%] max-w-none -translate-x-1/2" style={{ width: "150%", filter: c.met ? undefined : "brightness(0) opacity(.35)" }} />
                  </span>
                  <span className="text-[11px] font-extrabold leading-tight">{c.emoji} {c.name}</span>
                  {c.met ? <span className="text-[10px] leading-tight text-[#a87866]">{c.persona}<br />{c.visits}回 {c.bestGrade && <b style={{ color: GRADE_COL[c.bestGrade] }}>最高{c.bestGrade}</b>}</span> : <span className="text-[10px] text-[#a87866]">まだ会っていない</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {open && <CustomerModal id={open} onClose={() => setOpen(null)} />}
    </Screen>
  );
}
