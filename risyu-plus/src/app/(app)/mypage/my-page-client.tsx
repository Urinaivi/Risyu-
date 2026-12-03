"use client";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/lib/api-client";
import { Button, Card, ErrorText, Field, inputClass } from "@/components/ui";
import { RecoveryKeyView } from "@/components/recovery-key-view";

type InviteInfo = { active: { expiresAt: string } | null; memberExists: boolean };
const fmt = (iso: string) => new Date(iso).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

export function MyPageClient({ nickname, role }: { nickname: string; role: "admin" | "member" }) {
  const router = useRouter();

  async function logout() {
    await callApi("POST", "/api/auth/logout", {});
    router.replace("/login");
  }

  return (
    <div className="flex flex-col gap-4">
      <Card title="アカウント">
        <p className="mb-4 text-sm">ニックネーム：<strong>{nickname}</strong>（{role === "admin" ? "管理者" : "メンバー"}）</p>
        <Button variant="ghost" onClick={logout}>ログアウト</Button>
      </Card>
      {role === "admin" && <><InviteCard /><RecoveryCard /></>}
    </div>
  );
}

function InviteCard() {
  const [info, setInfo] = useState<InviteInfo | null>(null);
  const [code, setCode] = useState<{ code: string; expiresAt: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const r = await callApi<InviteInfo>("GET", "/api/invites");
    if (r.ok) setInfo(r.data); else setError(r.message);
  }, []);
  useEffect(() => {
    let alive = true;
    callApi<InviteInfo>("GET", "/api/invites").then((r) => {
      if (!alive) return;
      if (r.ok) setInfo(r.data); else setError(r.message);
    });
    return () => { alive = false; };
  }, []);

  async function issue(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const password = String(new FormData(form).get("password"));
    setBusy(true); setError(null);
    const r = await callApi<{ code: string; expiresAt: string }>("POST", "/api/invites", { password });
    setBusy(false);
    if (r.ok) { setCode(r.data); form.reset(); void load(); } else setError(r.message);
  }
  async function revoke() {
    setBusy(true); setError(null);
    const r = await callApi("DELETE", "/api/invites");
    setBusy(false);
    if (r.ok) { setCode(null); void load(); } else setError(r.message);
  }

  return (
    <Card title="彼氏を招待する">
      <ErrorText message={error} />
      {!info ? <p className="text-sm text-muted">読み込み中…</p> : info.memberExists ? (
        <p className="text-sm text-muted">2人とも登録済みです。</p>
      ) : (
        <>
          {code && (
            <div className="mb-4">
              <p className="mb-2 text-sm">招待コード（{fmt(code.expiresAt)}まで・1回だけ使えます。この画面を閉じると再表示できません）</p>
              <p className="select-all rounded-xl border border-border bg-white px-3 py-4 text-center font-mono text-xl tracking-widest">{code.code}</p>
            </div>
          )}
          {info.active && !code && <p className="mb-4 text-sm text-muted">有効な招待コードがあります（{fmt(info.active.expiresAt)}まで）。コードは再表示できないため、必要なら取り消して作り直してください。</p>}
          <form onSubmit={issue}>
            <Field label="あなたのパスワード" hint="確認のため、もう一度入力してください">
              <input name="password" type="password" autoComplete="current-password" required className={inputClass} />
            </Field>
            <Button type="submit" busy={busy}>{info.active ? "作り直す" : "招待コードを発行"}</Button>
          </form>
          {info.active && <div className="mt-3"><Button variant="ghost" onClick={revoke} busy={busy}>招待を取り消す</Button></div>}
        </>
      )}
    </Card>
  );
}

function RecoveryCard() {
  const [key, setKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function rotate(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const password = String(new FormData(form).get("password"));
    setBusy(true); setError(null);
    const r = await callApi<{ recoveryKey: string }>("POST", "/api/recovery-key/rotate", { password });
    setBusy(false);
    if (r.ok) { setKey(r.data.recoveryKey); form.reset(); } else setError(r.message);
  }

  return (
    <Card title="復旧キー">
      {key ? (
        <RecoveryKeyView recoveryKey={key} doneLabel="閉じる" onDone={() => setKey(null)} />
      ) : (
        <form onSubmit={rotate}>
          <p className="mb-4 text-sm text-muted">復旧キーを新しくします。以前のキーは使えなくなります。</p>
          <ErrorText message={error} />
          <Field label="あなたのパスワード"><input name="password" type="password" autoComplete="current-password" required className={inputClass} /></Field>
          <Button type="submit" busy={busy}>復旧キーを作り直す</Button>
        </form>
      )}
    </Card>
  );
}
