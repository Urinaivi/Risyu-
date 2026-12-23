"use client";
import Link from "next/link";
import { useEffect } from "react";
import { Card } from "@/components/ui";
import { APP_VERSION, RELEASES } from "@/lib/version";

/** 「見た」しるしは、この端末のCookieに残す（大事なデータではないので） */
export function markSeen(): void { document.cookie = `risyu_seen_ver=${APP_VERSION}; path=/; max-age=31536000; samesite=lax`; }
export function seenVersion(): string | null { return document.cookie.match(/(?:^|; )risyu_seen_ver=([^;]*)/)?.[1] ?? null; }

export function WhatsNew() {
  useEffect(() => { markSeen(); }, []);
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-bold text-primary">🎉 新しくなったところ</h1>
      <p className="text-sm text-muted">いまのバージョン：{APP_VERSION}</p>
      {RELEASES.map((r) => (
        <Card key={r.version} title={`${r.version}　${r.title}`}>
          <p className="mb-2 text-xs text-muted">{r.date.replace(/-/g, "/")}</p>
          <ul className="flex flex-col gap-2 text-sm">{r.notes.map((n) => <li key={n}>{n}</li>)}</ul>
        </Card>
      ))}
      <Link href="/home" className="text-center text-sm font-bold text-accent-strong underline">ホームへ戻る</Link>
    </div>
  );
}
