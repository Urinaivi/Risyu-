"use client";
import { useCallback, useEffect, useState } from "react";
import { callApi } from "@/lib/api-client";
import { Button, ErrorText } from "@/components/ui";

type State = { publicKey: string; prefs: { letters: boolean; money: boolean; login: boolean; points: boolean }; devices: number };
type Support = "checking" | "ok" | "needs-home-screen" | "unsupported";

function keyBytes(b64url: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (b64url.length % 4)) % 4);
  const raw = atob((b64url + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}
const same = (a: ArrayBuffer | null, b: Uint8Array) => !!a && new Uint8Array(a).length === b.length && new Uint8Array(a).every((v, i) => v === b[i]);

const LABELS = [
  ["letters", "お便り", "お便りが届いたとき・解決したとき"],
  ["money", "お金", "お金の記録・返済・相殺があったとき"],
  ["points", "ポイカツ", "ご褒美券の使用申請・承認、ご褒美案の申請があったとき"],
  ["login", "ログイン", "相手がログインしたとき（1時間に1回まで）"],
] as const;

export function NotifySettings() {
  const [support, setSupport] = useState<Support>("checking");
  const [state, setState] = useState<State | null>(null);
  const [subscribed, setSubscribed] = useState(false);
  const [denied, setDenied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const standalone = (navigator as Navigator & { standalone?: boolean }).standalone === true
      || window.matchMedia("(display-mode: standalone)").matches;
    const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
      setSupport(ios && !standalone ? "needs-home-screen" : "unsupported");
      return;
    }
    setSupport("ok");
    setDenied(Notification.permission === "denied");
    const cfg = await callApi<State>("GET", "/api/push/config");
    if (!cfg.ok) { setError(cfg.message); return; }
    setState(cfg.data);
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub && Notification.permission === "granted") {
      if (same(sub.options.applicationServerKey, keyBytes(cfg.data.publicKey))) {
        const j = sub.toJSON();
        // サーバー側の登録が消えていても復活するように、毎回そっと登録し直す
        if (j.endpoint && j.keys) await callApi("POST", "/api/push/subscribe", { endpoint: j.endpoint, keys: j.keys });
        setSubscribed(true);
      } else {
        await sub.unsubscribe(); // 鍵が変わっていたら、古い登録は捨てる
        setSubscribed(false);
      }
    } else setSubscribed(false);
  }, []);
  useEffect(() => { const t = setTimeout(() => void refresh(), 0); return () => clearTimeout(t); }, [refresh]);

  async function enable() {
    if (busy || !state) return;
    setBusy(true); setError(null); setInfo(null);
    try {
      const perm = await Notification.requestPermission(); // 押した直後に聞く（iPhoneの決まり）
      if (perm !== "granted") { setDenied(perm === "denied"); setError("通知が許可されませんでした。iPhoneの「設定」→「通知」→ Risyu+ で許可してください"); return; }
      const reg = await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription())
        ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(state.publicKey) }));
      const j = sub.toJSON();
      const r = await callApi("POST", "/api/push/subscribe", { endpoint: j.endpoint, keys: j.keys });
      if (!r.ok) { setError(r.message); return; }
      setSubscribed(true); setInfo("通知をオンにしました。「テスト通知を送る」で確認できます");
      await refresh();
    } catch {
      setError("通知を登録できませんでした。ホーム画面に追加したアプリから開いているか確認してください");
    } finally { setBusy(false); }
  }
  async function disable() {
    if (busy) return;
    setBusy(true); setError(null); setInfo(null);
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await callApi("POST", "/api/push/unsubscribe", { endpoint: sub.endpoint });
        await sub.unsubscribe();
      }
      setSubscribed(false); setInfo("この端末の通知をオフにしました");
      await refresh();
    } finally { setBusy(false); }
  }
  async function test() {
    if (busy) return;
    setBusy(true); setError(null); setInfo(null);
    const r = await callApi<{ sent: number }>("POST", "/api/push/test", {});
    setBusy(false);
    if (r.ok) setInfo("テスト通知を送りました。数秒待っても届かないときは、一度オフにして、もう一度オンにしてください"); else setError(r.message);
  }
  async function toggle(k: "letters" | "money" | "login" | "points") {
    if (!state) return;
    const next = !state.prefs[k];
    setState({ ...state, prefs: { ...state.prefs, [k]: next } });
    const r = await callApi<{ prefs: State["prefs"] }>("PATCH", "/api/push/prefs", { [k]: next });
    if (r.ok) setState((s) => (s ? { ...s, prefs: r.data.prefs } : s));
    else { setError(r.message); await refresh(); }
  }

  if (support === "checking") return <p className="text-sm text-muted">確認中…</p>;
  if (support === "needs-home-screen")
    return (
      <div className="flex flex-col gap-2 text-sm">
        <p className="rounded-2xl bg-accent-soft p-3">iPhoneでは、Safariの「共有」ボタン →「ホーム画面に追加」をして、<b>ホーム画面のアイコンから開いた</b>ときだけ通知が使えます。</p>
        <p className="text-muted">iOS 16.4 以上が必要です。追加したアプリを開き直して、もう一度この画面を開いてください。</p>
      </div>
    );
  if (support === "unsupported") return <p className="rounded-2xl bg-accent-soft p-3 text-sm">この端末・ブラウザは、通知に対応していません。</p>;

  return (
    <div className="flex flex-col gap-4">
      <ErrorText message={error} />
      {info && <p role="status" className="rounded-xl bg-accent-soft px-3 py-2 text-sm">{info}</p>}
      <div className="rounded-2xl bg-field p-3 text-sm">
        この端末の通知：<b>{subscribed ? "オン" : "オフ"}</b>
        {denied && <p className="mt-1 text-xs text-danger">通知が拒否されています。iPhoneの「設定」→「通知」→ Risyu+ で許可してください。</p>}
      </div>
      {subscribed ? (
        <div className="grid gap-2">
          <Button type="button" onClick={test} busy={busy}>テスト通知を送る</Button>
          <Button type="button" variant="ghost" onClick={disable} busy={busy}>この端末の通知をオフにする</Button>
        </div>
      ) : (
        <Button type="button" onClick={enable} busy={busy} disabled={!state || denied}>通知をオンにする</Button>
      )}
      {state && (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-bold">受け取る通知</legend>
          {LABELS.map(([k, name, desc]) => (
            <label key={k} className="flex min-h-14 items-center gap-3 rounded-2xl border border-border bg-surface px-4 py-2">
              <input type="checkbox" className="h-6 w-6 accent-[var(--accent-strong)]" checked={state.prefs[k]} onChange={() => toggle(k)} />
              <span><span className="block text-sm font-bold">{name}</span><span className="block text-xs text-muted">{desc}</span></span>
            </label>
          ))}
          <p className="text-xs text-muted">通知には、金額やお便りの内容は出しません。生理の記録は、通知しません。</p>
        </fieldset>
      )}
    </div>
  );
}
