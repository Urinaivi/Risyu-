"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { callApi } from "@/lib/api-client";
import { Button, Card, ErrorText, Field, inputClass, Shell } from "@/components/ui";
import { RecoveryKeyView } from "@/components/recovery-key-view";

export default function RecoverPage() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [newKey, setNewKey] = useState<string | null>(null);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true); setError(null);
    const r = await callApi<{ newRecoveryKey: string }>("POST", "/api/auth/recover", {
      recoveryKey: String(f.get("recoveryKey")), nickname: String(f.get("nickname")), newPassword: String(f.get("newPassword")),
    });
    setBusy(false);
    if (r.ok) setNewKey(r.data.newRecoveryKey); else setError(r.message);
  }

  return (
    <Shell>
      <Card title={newKey ? "新しい復旧キーを保管してください" : "パスワードの再設定"}>
        {newKey ? (
          <>
            <p className="mb-3 text-sm text-muted">パスワードを再設定しました。以前の復旧キーは使えなくなり、すべての端末がログアウトされました。</p>
            <RecoveryKeyView recoveryKey={newKey} doneLabel="ログインへ" onDone={() => router.replace("/login")} />
          </>
        ) : (
          <form onSubmit={submit}>
            <p className="mb-4 text-sm text-muted">管理者の復旧キーで、2人どちらのパスワードも再設定できます。</p>
            <ErrorText message={error} />
            <Field label="復旧キー"><input name="recoveryKey" autoCapitalize="characters" autoComplete="off" required className={inputClass} /></Field>
            <Field label="再設定するアカウントのニックネーム"><input name="nickname" required className={inputClass} /></Field>
            <Field label="新しいパスワード" hint="10文字以上128文字以内"><input name="newPassword" type="password" minLength={10} maxLength={128} autoComplete="new-password" required className={inputClass} /></Field>
            <Button type="submit" busy={busy}>再設定する</Button>
          </form>
        )}
      </Card>
      <p className="text-center text-sm"><Link href="/login" className="text-accent-strong underline">ログインへ戻る</Link></p>
    </Shell>
  );
}
