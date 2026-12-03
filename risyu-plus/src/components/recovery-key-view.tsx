"use client";
import { useState } from "react";
import { Button } from "./ui";

/** 復旧キーを1回だけ表示する。保存した確認にチェックしないと先へ進めない。 */
export function RecoveryKeyView({ recoveryKey, onDone, doneLabel }: { recoveryKey: string; onDone: () => void; doneLabel: string }) {
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  return (
    <div>
      <p className="mb-3 text-sm">パスワードを忘れたときに使う「復旧キー」です。<strong>この画面でしか表示されません。</strong>紙に書くなどして、安全な場所に保管してください。</p>
      <p className="mb-3 select-all break-all rounded-xl border border-border bg-white px-3 py-4 text-center font-mono text-lg tracking-wider">{recoveryKey}</p>
      <div className="mb-3">
        <Button variant="ghost" type="button" onClick={async () => { try { await navigator.clipboard.writeText(recoveryKey); setCopied(true); } catch { setCopied(false); } }}>
          {copied ? "コピーしました" : "コピーする"}
        </Button>
      </div>
      <label className="mb-4 flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1 h-5 w-5" checked={saved} onChange={(e) => setSaved(e.target.checked)} />
        <span>復旧キーを安全な場所に保管しました</span>
      </label>
      <Button disabled={!saved} onClick={onDone}>{doneLabel}</Button>
    </div>
  );
}
