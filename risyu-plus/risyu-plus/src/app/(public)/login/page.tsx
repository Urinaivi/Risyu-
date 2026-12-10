"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { callApi } from "@/lib/api-client";
import { Button, Card, ErrorText, Field, inputClass, Shell } from "@/components/ui";

export default function LoginPage() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true); setError(null);
    const r = await callApi("POST", "/api/auth/login", { nickname: String(f.get("nickname")), password: String(f.get("password")) });
    setBusy(false);
    if (r.ok) router.replace("/home"); else setError(r.message);
  }

  return (
    <Shell>
      <Card title="ログイン">
        <form onSubmit={submit}>
          <ErrorText message={error} />
          <Field label="ニックネーム"><input name="nickname" autoComplete="username" required className={inputClass} /></Field>
          <Field label="パスワード"><input name="password" type="password" autoComplete="current-password" required className={inputClass} /></Field>
          <Button type="submit" busy={busy}>ログイン</Button>
        </form>
      </Card>
      <p className="text-center text-sm">
        <Link href="/join" className="text-accent-strong underline">招待コードをお持ちの方</Link>
        <span className="mx-2 text-muted">|</span>
        <Link href="/recover" className="text-accent-strong underline">パスワードを忘れたとき</Link>
      </p>
    </Shell>
  );
}
