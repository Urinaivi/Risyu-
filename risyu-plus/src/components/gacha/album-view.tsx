/* eslint-disable @next/next/no-img-element */
"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Button, ConfirmButton, ErrorText, Modal } from "@/components/ui";
import { callApi } from "@/lib/api-client";

type Entry = { id: string; meta: { themeName: string; count: number; at: string }; createdAt: string };
const label = (e: Entry) => `${e.meta.themeName}・${e.meta.count === 10 ? "10連" : "1回"}・${new Date(e.createdAt).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}`;

export function AlbumView() {
  const [list, setList] = useState<Entry[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<Entry | null>(null);
  const load = useCallback(() => { callApi<{ albums: Entry[] }>("GET", "/api/gacha/albums").then((r) => { if (r.ok) setList(r.data.albums); else setErr(r.message); }); }, []);
  useEffect(() => { load(); }, [load]);
  if (!list) return err ? <ErrorText message={err} /> : <p className="py-10 text-center text-sm text-muted">読み込み中…</p>;
  return (
    <div className="flex flex-col gap-3">
      <Link href="/gacha" className="text-sm text-accent-strong underline">← ガチャへ</Link>
      <p className="text-xs text-muted">ガチャの結果は、自動でここに保存されます（新しい60枚まで）。あなただけが見られます。</p>
      {list.length === 0 && <p className="py-6 text-center text-sm text-muted">まだ保存された結果がありません</p>}
      <div className="grid grid-cols-2 gap-3">
        {list.map((e) => (
          <button key={e.id} type="button" onClick={() => setOpen(e)} className="overflow-hidden rounded-2xl border border-border bg-surface text-left">
            <img src={`/api/gacha/albums/${e.id}`} alt={label(e)} loading="lazy" className="w-full" />
            <p className="p-2 text-[11px]">{label(e)}</p>
          </button>
        ))}
      </div>
      <ErrorText message={err} />
      <Modal open={open !== null} onClose={() => setOpen(null)} title={open ? label(open) : ""}>
        {open && (
          <div className="flex flex-col gap-3">
            <img src={`/api/gacha/albums/${open.id}`} alt={label(open)} className="w-full rounded-2xl" />
            <a className="btn rounded-full bg-accent px-4 py-3 text-center text-sm font-bold text-white" href={`/api/gacha/albums/${open.id}`} download={`gacha-${open.id.slice(0, 8)}.png`}>画像を保存</a>
            <ConfirmButton label="この画像を削除" message="このアルバムの画像を削除しますか？" confirmLabel="削除する" onConfirm={async () => { const r = await callApi("DELETE", `/api/gacha/albums/${open.id}`); if (r.ok) { setOpen(null); load(); } else setErr(r.message); }} />
            <Button variant="ghost" onClick={() => setOpen(null)}>閉じる</Button>
          </div>
        )}
      </Modal>
    </div>
  );
}
