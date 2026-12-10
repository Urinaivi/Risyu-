"use client";
import { useEffect, useState } from "react";

/** Service Worker の登録と、オフライン／復帰の案内 */
export function PwaSupport() {
  const [online, setOnline] = useState(true);
  const [wasOffline, setWasOffline] = useState(false);

  useEffect(() => {
    if ("serviceWorker" in navigator && (window.location.protocol === "https:" || window.location.hostname === "localhost")) {
      navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => undefined);
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOnline(navigator.onLine);
    const off = () => { setOnline(false); setWasOffline(true); };
    const on = () => setOnline(true);
    window.addEventListener("offline", off);
    window.addEventListener("online", on);
    return () => { window.removeEventListener("offline", off); window.removeEventListener("online", on); };
  }, []);

  if (online && !wasOffline) return null;
  return (
    <div role="status" aria-live="polite" className="sticky top-0 z-30 bg-primary px-4 py-2 text-center text-sm text-primary-text">
      {!online ? (
        "オフラインです。保存や変更はできません。通信が戻るまでお待ちください。"
      ) : (
        <span>
          通信が戻りました。入力中の内容は自動では送信しません。{" "}
          <button type="button" className="min-h-11 underline" onClick={() => window.location.reload()}>最新の情報を読み込む</button>
        </span>
      )}
    </div>
  );
}
