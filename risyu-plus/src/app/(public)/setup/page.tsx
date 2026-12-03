"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { callApi } from "@/lib/api-client";
import { Button, Card, ErrorText, Field, inputClass, Shell } from "@/components/ui";
import { RecoveryKeyView } from "@/components/recovery-key-view";

export default function SetupPage() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recoveryKey, setRecoveryKey] = useState<string | null>(null);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true); setError(null);
    const r = await callApi<{ recoveryKey: string }>("POST", "/api/setup", {
      setupKey: String(f.get("setupKey")), nickname: String(f.get("nickname")), password: String(f.get("password")),
    });
    setBusy(false);
    if (r.ok) setRecoveryKey(r.data.recoveryKey); else setError(r.message);
  }

  return (
    <Shell>
      <Card title={recoveryKey ? "復旧キーを保管してください" : "はじめての設定（管理者）"}>
        {recoveryKey ? (
          <RecoveryKeyView recoveryKey={recoveryKey} doneLabel="はじめる" onDone={() => router.replace("/home")} />
        ) : (
          <form onSubmit={submit}>
            <p className="mb-4 text-sm text-muted">最初に登録する人が管理者になります。</p>
            <ErrorText message={error} />
            <Field label="セットアップキー" hint="デプロイ時に設定した秘密のキーです"><input name="setupKey" type="password" autoComplete="off" required className={inputClass} /></Field>
            <Field label="ニックネーム" hint="20文字以内"><input name="nickname" maxLength={20} autoComplete="username" required className={inputClass} /></Field>
            <Field label="パスワード" hint="10文字以上128文字以内"><input name="password" type="password" minLength={10} maxLength={128} autoComplete="new-password" required className={inputClass} /></Field>
            <Button type="submit" busy={busy}>登録する</Button>
          </form>
        )}
      </Card>
    </Shell>
  );
}
