"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { callApi } from "@/lib/api-client";
import { Button, Card, ErrorText, Field, inputClass, Shell } from "@/components/ui";

export default function JoinPage() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true); setError(null);
    const r = await callApi("POST", "/api/join", {
      inviteCode: String(f.get("inviteCode")), nickname: String(f.get("nickname")), password: String(f.get("password")),
    });
    setBusy(false);
    if (r.ok) router.replace("/home"); else setError(r.message);
  }

  return (
    <Shell>
      <Card title="招待コードで参加する">
        <form onSubmit={submit}>
          <ErrorText message={error} />
          <Field label="招待コード" hint="管理者が発行したコード（1時間・1回だけ有効）"><input name="inviteCode" autoCapitalize="characters" autoComplete="off" required className={inputClass} /></Field>
          <Field label="ニックネーム" hint="20文字以内"><input name="nickname" maxLength={20} autoComplete="username" required className={inputClass} /></Field>
          <Field label="パスワード" hint="10文字以上128文字以内"><input name="password" type="password" minLength={10} maxLength={128} autoComplete="new-password" required className={inputClass} /></Field>
          <Button type="submit" busy={busy}>参加する</Button>
        </form>
      </Card>
      <p className="text-center text-sm"><Link href="/login" className="text-accent-strong underline">ログインへ戻る</Link></p>
    </Shell>
  );
}
