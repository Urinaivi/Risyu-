"use client";
import { useEffect, useState } from "react";
import { Button, Card, ErrorText, Field, inputClass } from "@/components/ui";
import { callApi } from "@/lib/api-client";
import { YAKU, checkConfig, enabledKinds, totalTiles, type MjConfig } from "@/lib/gacha/mahjong";

/** ふたり麻雀の設定（牌の数・種類、配牌・持ち点・局数、役・ドラ、チケットと1日の回数） */
export function MahjongAdmin() {
  const [c, setC] = useState<MjConfig | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void callApi<{ config: MjConfig }>("GET", "/api/gacha/admin/mahjong").then((r) => { if (!alive) return; if (r.ok) setC(r.data.config); else setErr(r.message); });
    return () => { alive = false; };
  }, []);
  if (!c) return <><ErrorText message={err} />{!err && <p className="py-6 text-center text-sm text-muted">読み込み中…</p>}</>;
  const set = (p: Partial<MjConfig>) => { setC({ ...c, ...p }); setMsg(null); };
  const num = (key: "maxGames" | "playTickets" | "winTickets" | "hands" | "startPoints" | "riichiStick" | "tenpaiPay" | "deadWall") => (
    <input inputMode="numeric" className={inputClass} value={String(c[key])} onChange={(e) => { const v = e.target.value.replace(/[^0-9]/g, ""); set({ [key]: v === "" ? 0 : Number(v) } as Partial<MjConfig>); }} />
  );
  const tn = (key: "copies" | "redMan" | "redPin" | "redSou", max: number) => (
    <select className={inputClass} value={c.tiles[key]} onChange={(e) => set({ tiles: { ...c.tiles, [key]: Number(e.target.value) } })}>
      {Array.from({ length: max + 1 }, (_, i) => i).filter((i) => key !== "copies" || i >= 1).map((i) => <option key={i} value={i}>{i}</option>)}
    </select>
  );
  const chk = (label: string, v: boolean, f: (b: boolean) => void, hint?: string) => (
    <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" className="h-5 w-5" checked={v} onChange={(e) => f(e.target.checked)} /><span>{label}{hint && <span className="block text-[11px] text-muted">{hint}</span>}</span></label>
  );
  const problem = checkConfig(c);
  async function save() {
    setErr(null); setMsg(null);
    const r = await callApi<{ config: MjConfig }>("PUT", "/api/gacha/admin/mahjong", c);
    if (r.ok) { setC(r.data.config); setMsg("保存しました"); } else setErr(r.message);
  }
  const normal = YAKU.filter((y) => !y.yakuman), full = YAKU.filter((y) => y.yakuman);
  return (
    <>
      <Card title="チケットと回数">
        <Field label="1日に遊べる対戦の回数（ひとりあたり）">{num("maxGames")}</Field>
        <Field label="遊んだぶんのチケット（勝っても負けても、ふたりに）">{num("playTickets")}</Field>
        <Field label="勝ちボーナス（勝った人に、さらに）">{num("winTickets")}</Field>
      </Card>
      <Card title="牌の数・種類">
        <Field label="萬子（マンズ）" hint="二人打ちでは、2〜8萬をぬくのが一般的です">
          <select className={inputClass} value={c.tiles.man} onChange={(e) => set({ tiles: { ...c.tiles, man: e.target.value as MjConfig["tiles"]["man"] } })}>
            <option value="19">1萬と9萬だけ（おすすめ）</option><option value="all">ぜんぶ（1〜9萬）</option><option value="none">なし</option>
          </select>
        </Field>
        {chk("筒子（ピンズ）をつかう", c.tiles.pin, (b) => set({ tiles: { ...c.tiles, pin: b } }))}
        {chk("索子（ソーズ）をつかう", c.tiles.sou, (b) => set({ tiles: { ...c.tiles, sou: b } }))}
        {chk("字牌（東南西北・白發中）をつかう", c.tiles.honors, (b) => set({ tiles: { ...c.tiles, honors: b } }))}
        <Field label="同じ牌の枚数（1種類あたり）">{tn("copies", 4)}</Field>
        <div className="grid grid-cols-3 gap-2">
          <Field label="赤5萬">{tn("redMan", c.tiles.copies)}</Field><Field label="赤5筒">{tn("redPin", c.tiles.copies)}</Field><Field label="赤5索">{tn("redSou", c.tiles.copies)}</Field>
        </div>
        <p className={`mt-1 text-sm font-bold ${problem ? "text-red-600" : ""}`}>牌の種類 {enabledKinds(c).length}種 × {c.tiles.copies}枚 ＝ 合計 {totalTiles(c)}枚{problem ? `　⚠ ${problem}` : "　✓ 遊べます"}</p>
        <Field label="王牌（ドラ表示などで使う、取りおきの牌）の枚数">{num("deadWall")}</Field>
      </Card>
      <Card title="配牌・持ち点・局数">
        <Field label="配牌の枚数" hint="少ないほど、はやく終わります">
          <select className={inputClass} value={c.handSize} onChange={(e) => set({ handSize: Number(e.target.value) as 7 | 10 | 13 })}><option value={13}>13枚（ふつう）</option><option value={10}>10枚</option><option value={7}>7枚</option></select>
        </Field>
        <Field label="持ち点">{num("startPoints")}</Field>
        <Field label="局の数" hint="親がつづく連荘も、1局とかぞえます。4局で東風戦くらいの長さ">{num("hands")}</Field>
        <Field label="リーチ棒の点数">{num("riichiStick")}</Field>
        <Field label="流局のとき、ノーテンの人がテンパイの人にはらう点">{num("tenpaiPay")}</Field>
        {chk("親があがったら、親をつづける（連荘）", c.renchan, (b) => set({ renchan: b }))}
        {chk("持ち点がマイナスになったら、そこで終わり（トビ）", c.tobi, (b) => set({ tobi: b }))}
        {chk("切り上げ満貫（30符4飜・60符3飜を満貫にする）", c.kiriage, (b) => set({ kiriage: b }))}
      </Card>
      <Card title="ドラ">
        {chk("ドラ", c.dora, (b) => set({ dora: b }))}
        {chk("裏ドラ（リーチであがったとき）", c.uraDora, (b) => set({ uraDora: b }))}
        {chk("赤ドラ", c.redDora, (b) => set({ redDora: b }), "OFFにすると、赤牌は山に入りません")}
      </Card>
      <Card title="役">
        <p className="mb-2 text-xs text-muted">チェックをはずした役は、つかえません（その役だけの手は、あがれなくなります）。</p>
        {normal.map((y) => chk(`${y.name}（${y.han}飜）`, c.yaku[y.id] !== false, (b) => set({ yaku: { ...c.yaku, [y.id]: b } })))}
        <div className="mt-2 border-t border-border pt-2">
          {chk("役満・数え役満をつかう", c.yakumanOn, (b) => set({ yakumanOn: b }))}
          {full.map((y) => chk(`${y.name}（役満）`, c.yaku[y.id] !== false, (b) => set({ yaku: { ...c.yaku, [y.id]: b } })))}
        </div>
      </Card>
      {msg && <p role="status" className="text-sm font-bold text-accent-strong">{msg}</p>}
      <ErrorText message={err} />
      <Button onClick={save} disabled={!!problem}>保存</Button>
      <p className="text-xs text-muted">※ いま対戦中のゲームは、はじまったときの設定のままです。保存した設定は、つぎの対戦から使われます。</p>
    </>
  );
}
