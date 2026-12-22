"use client";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { callApi, downloadApi } from "@/lib/api-client";
import { Button, ErrorText, Field, MenuItem, MenuLink, inputClass } from "@/components/ui";
import { Avatar, usePeople } from "@/components/people";
import { DEFAULT_COLOR, PRESET_COLORS, isHexColor } from "@/lib/theme-color";
import { SfxSettings } from "@/components/sfx-settings";
import { NotifySettings } from "@/components/notify-settings";
import { RecoveryKeyView } from "@/components/recovery-key-view";

type InviteInfo = { active: { expiresAt: string } | null; memberExists: boolean };
const fmt = (iso: string) => new Date(iso).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

export function MyPageClient({ nickname, role }: { nickname: string; role: "admin" | "member" }) {
  const router = useRouter();
  const { me } = usePeople();
  const [counts, setCounts] = useState<{ unread: number; unseenResolutions: number } | null>(null);
  useEffect(() => {
    let alive = true;
    callApi<{ unread: number; unseenResolutions: number }>("GET", "/api/letters/counts").then((r) => { if (alive && r.ok) setCounts(r.data); });
    return () => { alive = false; };
  }, []);

  async function logout() {
    await callApi("POST", "/api/auth/logout", {});
    router.replace("/login");
  }
  const letterBadge = role === "admin" ? counts?.unread : counts?.unseenResolutions;

  return (
    <div className="flex flex-col gap-3">
      <section className="flex flex-col items-center gap-2 rounded-3xl border border-border bg-surface px-5 py-6 shadow-sm">
        <Avatar person={me} size="lg" />
        <h1 className="text-xl font-bold">{me?.nickname ?? nickname}</h1>
        <p className="rounded-full bg-accent-soft px-3 py-0.5 text-xs font-semibold text-primary">{role === "admin" ? "管理者" : "ポイカツ管理者"}</p>
      </section>

      <MenuItem title="プロフィール" description="アイコンとニックネーム" icon="🧸"><ProfileForm role={role} fallbackNickname={nickname} /></MenuItem>
      <MenuLink href="/letters" title="お便り" description="エラーの報告や、ほしい機能を送る" icon="💌" badge={letterBadge} />
      <MenuItem title="表示設定" description="テーマカラーと、ダーク表示" icon="🎨"><SettingsForm /></MenuItem>
      <MenuItem title="効果音" description="ぽん・ガチャの音" icon="🔊"><SfxSettings /></MenuItem>
      <MenuItem title="通知" description="iPhoneへのお知らせ" icon="🔔"><NotifySettings /></MenuItem>
      <MenuItem title="パスワードの変更" icon="🔑"><PasswordForm /></MenuItem>
      {role === "admin" && (
        <>
          <MenuItem title="彼氏を招待する" description="招待コードを発行" icon="🎀"><InviteForm /></MenuItem>
          <MenuItem title="復旧キー" description="パスワードを忘れたとき用" icon="🛟"><RecoveryForm /></MenuItem>
          <MenuItem title="バックアップ" description="暗号化して書き出す" icon="💾"><BackupForm /></MenuItem>
        </>
      )}
      <MenuItem title="ログアウト" icon="👋">
        <p className="mb-4 text-sm text-muted">ログアウトしますか？</p>
        <Button variant="ghost" onClick={logout}>ログアウトする</Button>
      </MenuItem>
    </div>
  );
}

type Profile = { nickname: string; role: "admin" | "member"; avatar: string | null; theme: "light" | "dark"; themeColor: string | null };

/** 画像を正方形に切り抜いて縮小し、JPEGにする（100KB以下になるまで画質を下げる） */
async function compressAvatar(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const size = 192;
  const canvas = document.createElement("canvas");
  canvas.width = size; canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("画像を処理できませんでした");
  const side = Math.min(bitmap.width, bitmap.height);
  ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, size, size);
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, size, size);
  for (const q of [0.85, 0.7, 0.55, 0.4]) {
    const url = canvas.toDataURL("image/jpeg", q);
    if ((url.length - url.indexOf(",") - 1) * 0.75 <= 95 * 1024) return url;
  }
  throw new Error("画像が大きすぎます。別の画像を選んでください");
}

function ProfileForm({ role, fallbackNickname }: { role: "admin" | "member"; fallbackNickname: string }) {
  const router = useRouter();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [nick, setNick] = useState(fallbackNickname);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    callApi<Profile>("GET", "/api/me/profile").then((r) => {
      if (!alive) return;
      if (r.ok) { setProfile(r.data); setNick(r.data.nickname); } else setError(r.message);
    });
    return () => { alive = false; };
  }, []);

  async function patch(body: Record<string, unknown>, doneMsg: string) {
    setBusy(true); setError(null); setDone(null);
    const r = await callApi<Profile>("PATCH", "/api/me/profile", body);
    setBusy(false);
    if (r.ok) { setProfile(r.data); setNick(r.data.nickname); setDone(doneMsg); router.refresh(); } else setError(r.message);
  }
  async function pick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      await patch({ avatar: await compressAvatar(file) }, "画像を変更しました");
    } catch (err) {
      setError(err instanceof Error ? err.message : "画像を処理できませんでした");
    }
  }

  return (
    <>
      <ErrorText message={error} />
      {done && <p role="status" className="mb-4 rounded-xl bg-accent-soft px-3 py-2 text-sm">{done}</p>}
      <div className="mb-4 flex items-center gap-4">
        {profile?.avatar ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={profile.avatar} alt="プロフィール画像" width={72} height={72} className="size-[72px] rounded-full object-cover" />
        ) : (
          <div className="flex size-[72px] items-center justify-center rounded-full bg-accent-soft text-2xl" aria-hidden="true">{nick.slice(0, 1)}</div>
        )}
        <div className="flex flex-1 flex-col gap-2">
          <label className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-border bg-surface px-3 text-sm font-semibold">
            画像を選ぶ
            <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={pick} disabled={busy} />
          </label>
          {profile?.avatar && (
            <button type="button" className="min-h-11 text-sm text-accent-strong underline" disabled={busy} onClick={() => patch({ avatar: null }, "画像を削除しました")}>画像を削除</button>
          )}
        </div>
      </div>
      <p className="mb-4 text-xs text-muted">画像は小さく縮小してから保存します（100KB以下）。</p>
      <form onSubmit={(e) => { e.preventDefault(); void patch({ nickname: nick }, "ニックネームを変更しました"); }}>
        <Field label="ニックネーム（20文字まで）">
          <input className={inputClass} value={nick} maxLength={20} required onChange={(e) => setNick(e.target.value)} />
        </Field>
        <p className="mb-3 text-xs text-muted">{role === "admin" ? "管理者" : "ポイカツ管理者"}</p>
        <Button type="submit" busy={busy} disabled={!profile || nick.trim() === profile.nickname}>ニックネームを変更</Button>
      </form>
    </>
  );
}

function SettingsForm() {
  const router = useRouter();
  const [theme, setTheme] = useState<"light" | "dark" | null>(null);
  const [color, setColor] = useState<string | null>(null);
  const [custom, setCustom] = useState(DEFAULT_COLOR);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    callApi<Profile>("GET", "/api/me/profile").then((r) => {
      if (!alive || !r.ok) return;
      setTheme(r.data.theme); setColor(r.data.themeColor);
      if (isHexColor(r.data.themeColor)) setCustom(r.data.themeColor);
      setLoaded(true);
    });
    return () => { alive = false; };
  }, []);
  async function save(body: { theme?: "light" | "dark"; themeColor?: string | null }) {
    setError(null);
    const r = await callApi<{ theme: "light" | "dark"; themeColor: string | null }>("PATCH", "/api/me/settings", body);
    if (r.ok) { setTheme(r.data.theme); setColor(r.data.themeColor); router.refresh(); } else setError(r.message);
  }
  const current = color ?? DEFAULT_COLOR;
  return (
    <>
      <ErrorText message={error} />
      <Field label="テーマカラー" group hint="選ぶと、画面全体の色が変わります（あなたの画面だけ）">
        <div className="flex flex-wrap gap-3" role="radiogroup" aria-label="テーマカラー">
          {PRESET_COLORS.map((c) => (
            <button key={c.color} type="button" role="radio" aria-checked={current === c.color} aria-label={c.name} disabled={!loaded}
              onClick={() => { setCustom(c.color); void save({ themeColor: c.color }); }} style={{ backgroundColor: c.color }}
              className={`h-11 w-11 rounded-full border-2 border-surface shadow-sm ${current === c.color ? "ring-4 ring-primary" : "ring-1 ring-border"}`} />
          ))}
        </div>
        <div className="mt-4 flex items-center gap-3">
          <input type="color" aria-label="好きな色を選ぶ" value={custom} onChange={(e) => setCustom(e.target.value)} disabled={!loaded}
            className="h-12 w-16 cursor-pointer rounded-2xl border border-border bg-field p-1" />
          <button type="button" disabled={!loaded} onClick={() => save({ themeColor: custom })}
            className="min-h-12 flex-1 rounded-full border border-border bg-surface px-4 text-sm font-bold">この色にする</button>
        </div>
        {color && <button type="button" className="mt-3 min-h-11 text-sm text-accent-strong underline" onClick={() => save({ themeColor: null })}>標準の色にもどす</button>}
      </Field>
      <Field label="明るさ" group>
        <div className="grid grid-cols-2 gap-2">
          {([["light", "ライト"], ["dark", "ダーク"]] as const).map(([v, l]) => (
            <label key={v} className={`flex min-h-12 cursor-pointer items-center justify-center rounded-full border text-sm ${theme === v ? "border-primary bg-accent-soft font-bold" : "border-border bg-field"}`}>
              <input type="radio" name="theme" className="sr-only" checked={theme === v} disabled={theme === null} onChange={() => save({ theme: v })} />
              {l}
            </label>
          ))}
        </div>
      </Field>
    </>
  );
}

function PasswordForm() {
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    const next = String(fd.get("newPassword"));
    if (next !== String(fd.get("confirm"))) { setError("新しいパスワードが一致しません"); setDone(false); return; }
    setBusy(true); setError(null); setDone(false);
    const r = await callApi("PATCH", "/api/me/password", { currentPassword: String(fd.get("currentPassword")), newPassword: next });
    setBusy(false);
    if (r.ok) { setDone(true); form.reset(); } else setError(r.message);
  }
  return (
    <>
      <ErrorText message={error} />
      {done && <p role="status" className="mb-4 rounded-xl bg-accent-soft px-3 py-2 text-sm">変更しました。ほかの端末のログインは解除されました。</p>}
      <form onSubmit={submit}>
        <Field label="今のパスワード"><input name="currentPassword" type="password" autoComplete="current-password" required className={inputClass} /></Field>
        <Field label="新しいパスワード（10文字以上）"><input name="newPassword" type="password" autoComplete="new-password" required className={inputClass} /></Field>
        <Field label="新しいパスワード（もう一度）"><input name="confirm" type="password" autoComplete="new-password" required className={inputClass} /></Field>
        <Button type="submit" busy={busy}>パスワードを変更</Button>
      </form>
    </>
  );
}

function InviteForm() {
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
    <>
      <ErrorText message={error} />
      {!info ? <p className="text-sm text-muted">読み込み中…</p> : info.memberExists ? (
        <p className="text-sm text-muted">2人とも登録済みです。</p>
      ) : (
        <>
          {code && (
            <div className="mb-4">
              <p className="mb-2 text-sm">招待コード（{fmt(code.expiresAt)}まで・1回だけ使えます。この画面を閉じると再表示できません）</p>
              <p className="select-all rounded-xl border border-border bg-field px-3 py-4 text-center font-mono text-xl tracking-widest">{code.code}</p>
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
    </>
  );
}

function RecoveryForm() {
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
    <>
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
    </>
  );
}

function BackupForm() {
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function exportBackup(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    const password = String(fd.get("password"));
    const passphrase = String(fd.get("passphrase"));
    if (passphrase !== String(fd.get("passphrase2"))) { setError("バックアップ用のパスフレーズが、2回の入力で一致しません"); setDone(null); return; }
    setBusy(true); setError(null); setDone(null);
    const r = await downloadApi("/api/backup/export", { password, passphrase });
    setBusy(false);
    if (!r.ok) { setError(r.message); return; }
    const url = URL.createObjectURL(r.blob);
    const a = document.createElement("a");
    a.href = url; a.download = r.filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    form.reset();
    setDone(r.filename);
  }

  return (
    <>
      <p className="mb-2 text-sm text-muted">二人のデータを、暗号化したファイルとして保存します。Supabase の無料プランには自動バックアップがないため、ときどき書き出して、パソコンやクラウドなど別の場所に保管してください。</p>
      <p className="mb-4 text-xs text-muted">パスワードやログイン情報は入りません。合言葉（パスフレーズ）は、このアプリには保存されません。忘れるとファイルを開けなくなるので、ログインのパスワードとは別のものを、安全な場所に控えてください。</p>
      <ErrorText message={error} />
      {done && <p role="status" className="mb-4 rounded-xl bg-accent-soft px-3 py-2 text-sm">「{done}」を書き出しました。ダウンロードの保存先を確認してください。</p>}
      <form onSubmit={exportBackup}>
        <Field label="バックアップ用のパスフレーズ" hint="12文字以上。ログインのパスワードとは別のものにしてください">
          <input name="passphrase" type="password" autoComplete="new-password" minLength={12} required className={inputClass} />
        </Field>
        <Field label="パスフレーズをもう一度">
          <input name="passphrase2" type="password" autoComplete="new-password" minLength={12} required className={inputClass} />
        </Field>
        <Field label="あなたのパスワード" hint="確認のため、もう一度入力してください">
          <input name="password" type="password" autoComplete="current-password" required className={inputClass} />
        </Field>
        <Button type="submit" busy={busy}>暗号化して書き出す</Button>
      </form>
    </>
  );
}
