"use client";
import { useEffect, useState } from "react";
import { Button, Card, ErrorText, Field, inputClass } from "@/components/ui";
import { callApi } from "@/lib/api-client";
import { GRADES, RANK_NAMES, type BaristaCfg } from "@/lib/gacha/barista";
import { GameTab } from "./admin-view";
import { MahjongAdmin } from "./mahjong-admin";

/** ミニゲーム管理画面：ゲームごとに、チケットの量などを変えられる。新しいゲームが増えたら、ここにタブを足す */
export function MiniGameAdmin() {
  const [tab, setTab] = useState<"barista" | "mahjong" | "old">("barista");
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => setTab("barista")} className={`min-h-12 flex-1 rounded-full border-2 text-sm font-bold ${tab === "barista" ? "border-primary bg-accent-soft" : "border-border"}`}>☕ バリスタEveryday</button>
        <button type="button" onClick={() => setTab("mahjong")} className={`min-h-12 flex-1 rounded-full border-2 text-sm font-bold ${tab === "mahjong" ? "border-primary bg-accent-soft" : "border-border"}`}>🀄 ふたり麻雀</button>
        <button type="button" onClick={() => setTab("old")} className={`min-h-12 flex-1 rounded-full border-2 text-sm font-bold ${tab === "old" ? "border-primary bg-accent-soft" : "border-border"}`}>🎮 かりのゲーム3つ</button>
      </div>
      {tab === "barista" ? <BaristaAdmin /> : tab === "mahjong" ? <MahjongAdmin /> : <GameTab />}
    </div>
  );
}

function BaristaAdmin() {
  const [f, setF] = useState<{ maxPlays: string; winBonus: string; expAt: string[]; baseSalary: string[]; bonus: Record<string, string> } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void callApi<{ config: BaristaCfg }>("GET", "/api/gacha/admin/barista").then((r) => {
      if (!alive) return;
      if (!r.ok) { setErr(r.message); return; }
      const c = r.data.config;
      setF({ maxPlays: String(c.maxPlays), winBonus: String(c.winBonus), expAt: c.expAt.map(String), baseSalary: c.baseSalary.map(String), bonus: Object.fromEntries(GRADES.map((g) => [g, String(c.bonus[g])])) });
    });
    return () => { alive = false; };
  }, []);
  if (!f) return <><ErrorText message={err} />{!err && <p className="py-6 text-center text-sm text-muted">読み込み中…</p>}</>;
  async function save() {
    setErr(null); setMsg(null);
    const n = (v: string) => (v.trim() === "" ? NaN : Number(v));
    const body = { maxPlays: n(f!.maxPlays), winBonus: n(f!.winBonus), expAt: f!.expAt.map(n), baseSalary: f!.baseSalary.map(n), bonus: Object.fromEntries(GRADES.map((g) => [g, n(f!.bonus[g])])) };
    const all = [body.maxPlays, body.winBonus, ...body.expAt, ...body.baseSalary, ...Object.values(body.bonus)];
    if (!all.every(Number.isInteger)) { setErr("数字（整数）を入力してください"); return; }
    const r = await callApi("PUT", "/api/gacha/admin/barista", body);
    if (r.ok) setMsg("保存しました"); else setErr(r.message);
  }
  const arr = (key: "expAt" | "baseSalary", i: number, v: string) => setF({ ...f, [key]: f[key].map((x, j) => (j === i ? v : x)) });
  return (
    <>
      <Card title="全体">
        <Field label="1日に遊べる回数（1回＝お客さん1人）"><input inputMode="numeric" className={inputClass} value={f.maxPlays} onChange={(e) => setF({ ...f, maxPlays: e.target.value })} /></Field>
        <Field label="勝ちボーナスの枚数" hint="その日の最高の満足度が高かった人に、翌日以降つきます（引き分けはふたりとも）。0で、なし"><input inputMode="numeric" className={inputClass} value={f.winBonus} onChange={(e) => setF({ ...f, winBonus: e.target.value })} /></Field>
      </Card>
      <Card title="ランクごとの、必要経験値と基本給（チケット枚数）">
        <p className="mb-3 text-xs text-muted">必要経験値は「ここまでためたら、そのランクになる」合計の数。ランクが上がるほど大きくしてください。基本給は、そのランクの人がもらう、1プレイぶんのチケットです。</p>
        <div className="flex flex-col gap-2">
          {RANK_NAMES.map((name, i) => (
            <div key={name} className="grid grid-cols-[1fr_5rem_5rem] items-end gap-2">
              <span className="pb-3 text-sm font-bold">ランク{i + 1} {name}</span>
              <label className="text-[11px] text-muted">必要経験値<input inputMode="numeric" disabled={i === 0} className={inputClass} value={f.expAt[i]} onChange={(e) => arr("expAt", i, e.target.value)} /></label>
              <label className="text-[11px] text-muted">基本給<input inputMode="numeric" className={inputClass} value={f.baseSalary[i]} onChange={(e) => arr("baseSalary", i, e.target.value)} /></label>
            </div>
          ))}
        </div>
      </Card>
      <Card title="満足度ボーナス（チケット枚数）">
        <div className="grid grid-cols-5 gap-2">
          {GRADES.map((g) => (<label key={g} className="text-center text-xs font-bold">{g}<input inputMode="numeric" className={inputClass} value={f.bonus[g]} onChange={(e) => setF({ ...f, bonus: { ...f.bonus, [g]: e.target.value } })} /></label>))}
        </div>
        <p className="mt-2 text-xs text-muted">1プレイの給料 ＝ ランクの基本給 ＋ 満足度ボーナス</p>
      </Card>
      {msg && <p role="status" className="text-sm font-bold text-accent-strong">{msg}</p>}
      <ErrorText message={err} />
      <Button onClick={save}>保存</Button>
    </>
  );
}
