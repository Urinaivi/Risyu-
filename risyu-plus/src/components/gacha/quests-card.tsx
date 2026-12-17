"use client";
/* eslint-disable @next/next/no-img-element */

import { useState } from "react";
import { callApi } from "@/lib/api-client";
import { ErrorText } from "@/components/ui";

export type QuestItem = { id: string; label: string; reward: number; done: boolean; claimed: boolean };

/** 今日のクエスト（ガチャのトップに置く）。達成したものは「受け取る」でチケットをもらう */
export function QuestsCard({ quests, allBonusGranted, onChanged }: { quests: QuestItem[]; allBonusGranted: boolean; onChanged: () => void }) {
  const [error, setError] = useState<string | null>(null);
  async function claim(id: string) {
    setError(null);
    const r = await callApi("POST", "/api/gacha/quests/claim", { quest: id });
    if (!r.ok) setError(r.message); else onChanged();
  }
  return (
    <section aria-label="今日のクエスト" className="rounded-2xl border-2 border-[#f4a9c6] bg-white p-3 shadow-[0_3px_0_#f4a9c6]">
      <p className="text-[10px] font-bold tracking-widest text-[#c4467a]">DAILY QUEST</p>
      <h2 className="mb-2 text-lg font-extrabold text-[#6b3a56]">今日のクエスト</h2>
      <ul className="flex flex-col gap-2">
        {quests.map((q) => (
          <li key={q.id} className="flex items-center justify-between gap-2 text-sm">
            <span className="flex items-center gap-2">{q.claimed ? <img src="/gacha/ui/clear.png" alt="達成" className="h-6 w-6 object-contain" /> : <span aria-hidden>{q.done ? "🎁" : "⬜"}</span>}<span>{q.label}<span className="ml-1 text-xs text-muted">（＋{q.reward}）</span></span></span>
            {q.claimed ? <span className="shrink-0 text-xs text-muted">受け取り済み</span>
              : q.done ? <button type="button" className="min-h-9 shrink-0 rounded-full bg-accent px-3 text-xs font-bold text-white" onClick={() => claim(q.id)}>受け取る</button>
              : <span className="shrink-0 text-xs text-muted">まだ</span>}
          </li>
        ))}
      </ul>
      <ErrorText message={error} />
      <p className="mt-2 text-xs text-muted">{allBonusGranted ? "全部達成！ボーナスをもらいました" : "全部受け取ると、追加ボーナスがもらえます"}</p>
    </section>
  );
}
