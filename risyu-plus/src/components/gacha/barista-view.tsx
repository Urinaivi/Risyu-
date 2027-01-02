"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { callApi } from "@/lib/api-client";
import { showTicketGet } from "@/lib/gacha/ticket-popup";
import { CANVAS_H, CANVAS_W, type Layer } from "@/lib/gacha/avatar";
import {
  CATALOG, EMPTY_PAINT, extFor, TASTE_KEYS, TASTE_LABEL, TEMP_RANGE, computeTaste, isCold,
  type Catalog, type Category, type Drink, type Grade, type Ops, type Paint, type Taste,
} from "@/lib/gacha/barista";
import type { AskedLine, BaristaResult, BaristaState, PublicPlay } from "@/lib/gacha/barista-types";
import { playSfx } from "@/lib/sfx";
import { useAvatars } from "./avatar-data";
import { AvatarStack } from "./avatar-stack";
import { BackBtn, Badge, Bubble, DrinkCup, GameBtn, ItemIcon, Panel, Pill, Screen, SceneBox, ServedDrink, Sprite, surfaceColor } from "./barista-ui";
import { ArtPad, GrindPad, PourPad, ToppingPad } from "./barista-parts";
import { CustomerModal, UserBadge, UserModal } from "./barista-user";

const GRADE_COL: Record<Grade, string> = { S: "#e0457b", A: "#e8590c", B: "#2f9e44", C: "#1c7ed6", D: "#868e96" };
const NEW_DRINK = (): Drink => ({ base: "drip", bean: "colombia", grind: "medium", ext: "paper", milk: "none", syrup: "none", topping: "none", art: "none", sugar: 0, extractPos: 50, milkPos: 50, temp: 80 });
type Phase = "title" | "talk" | "craft" | "result";
type Asked = AskedLine;
const LEFT = "left-[max(0.75rem,env(safe-area-inset-left))]", RIGHT = "right-[max(0.75rem,env(safe-area-inset-right))]";

/** 自分のアバター：カウンターのむこうに立つ（下半身はカウンターでかくれる） */
function MeBehindCounter({ layers }: { layers: Layer[] | null }) {
  if (!layers) return null;
  return <div className="absolute" style={{ left: "50%", top: "25%", height: "42%", aspectRatio: `${CANVAS_W} / ${CANVAS_H}`, transform: "translateX(-50%)" }}><AvatarStack layers={layers} fluid label="わたし" /></div>;
}
function CustomerAtCounter({ sprite, name }: { sprite: number; name: string }) {
  return <Sprite n={sprite} name={name} className="absolute" style={{ left: "50%", top: "44.5%", height: "46%", transform: "translateX(-50%)" }} />;
}
/** 会話・結果：カウンター前（左下）に座るお客さん */
function CustomerFront({ sprite, name }: { sprite: number; name: string }) {
  return <Sprite n={sprite} name={name} className="pointer-events-none absolute left-[1%] bottom-0" style={{ height: "64dvh", transform: "translateY(20%)" }} />;
}

export function BaristaView({ isAdmin = false }: { isAdmin?: boolean }) {
  const router = useRouter();
  const [st, setSt] = useState<BaristaState | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState<Phase>("title");
  const [play, setPlay] = useState<PublicPlay | null>(null);
  const [asked, setAsked] = useState<Asked[]>([]);
  const [res, setRes] = useState<BaristaResult | null>(null);
  const [userOpen, setUserOpen] = useState(false);
  const [served, setServed] = useState<{ d: Drink; paint: Paint } | null>(null);
  const [isTest, setIsTest] = useState(false);
  const { data: avs, load: loadAv } = useAvatars();
  useEffect(() => { const t = setTimeout(() => void loadAv(), 0); return () => clearTimeout(t); }, [loadAv]);
  const me: Layer[] | null = avs?.avatars.find((x) => x.isMe)?.layers ?? null;
  const load = useCallback(async () => {
    const r = await callApi<BaristaState>("GET", "/api/gacha/barista");
    if (r.ok) { setSt(r.data); setErr(null); if (r.data.settled > 0) showTicketGet(r.data.settled, "勝ちボーナス"); } else setErr(r.message);
  }, []);
  useEffect(() => { const t = setTimeout(() => void load(), 0); return () => clearTimeout(t); }, [load]);

  async function start(test = false) {
    if (busy) return;
    setBusy(true); setErr(null); setIsTest(test);
    const r = await callApi<PublicPlay>("POST", "/api/gacha/barista/start", test ? { test: true } : {});
    setBusy(false);
    if (!r.ok) { setErr(r.message); void load(); return; }
    playSfx("chime"); setPlay(r.data); setAsked(r.data.asked); setPhase("talk");
  }
  const leave = () => { setPhase("title"); setErr(null); void load(); };

  if (phase === "talk" && play) return <Talk play={play} st={st} asked={asked} setAsked={setAsked} me={me} onExit={leave} onNext={() => { setPhase("craft"); playSfx("whoosh"); }} />;
  if (phase === "craft" && play) return <Craft test={isTest} play={play} asked={asked} catalog={st?.catalog ?? CATALOG} rank={play.rank} onExit={leave} onDone={(r, dr, pt) => { setRes(r); setServed({ d: dr, paint: pt }); setPhase("result"); void load(); }} />;
  if (phase === "result" && res) return <Result res={res} drink={served?.d ?? null} paint={served?.paint} me={me} onHome={() => router.push("/")} onAgain={() => { setPhase("title"); setRes(null); setPlay(null); }} />;

  // ---- タイトル ----
  const canPlay = !!st && (st.left > 0 || !!st.play);
  return (
    <Screen>
      <SceneBox kind="cafe" dim={0.1} />
      <div className={`absolute z-10 ${LEFT} top-3`}><Link href="/gacha/minigame" className="flex h-12 items-center justify-center gap-1 rounded-2xl border-2 border-[#e8c9bb] bg-[#fff4ee]/95 px-4 text-sm font-extrabold shadow-[0_3px_0_#d9b4a4] active:translate-y-0.5">◀ ミニゲームにもどる</Link></div>
      <div className={`absolute z-10 ${RIGHT} top-3`}><UserBadge st={st} me={me} onClick={() => setUserOpen(true)} /></div>
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-4">
        <div className="relative rounded-[3rem] border-4 border-[#e8c9bb] bg-[#fff8f3] px-10 py-5 text-center shadow-[0_5px_0_#d9b4a4]">
          <span className="absolute -top-4 left-1/2 -translate-x-1/2 text-3xl" aria-hidden>🎀</span>
          <h1 className="text-3xl font-extrabold text-[#8a4b38] [text-shadow:2px_2px_0_#f3d9cc] sm:text-4xl">☕ バリスタEveryday</h1>
          <p className="mt-1 text-xs font-bold text-[#a87866]">お客さんにぴったりの1杯を作ろう</p>
        </div>
        {st && (
          <div className="flex flex-wrap items-center justify-center gap-2 text-xs">
            <Badge>{st.rankName}</Badge>
            <Badge>のこり {st.left} 回</Badge>
            <Badge>最高 {st.high ?? "—"} 点</Badge>
          </div>
        )}
        <GameBtn busy={busy} disabled={!canPlay} onClick={() => void start(false)} className="mt-1 min-h-14 px-10 text-lg">{!st ? "よみこみ中…" : st.play ? "🐾 つづきから 🐾" : st.left > 0 ? "🐾 TAP TO START 🐾" : "今日はおしまい（また明日）"}</GameBtn>
        {err && <p role="alert" className="rounded-xl bg-white/90 px-3 py-1 text-sm font-bold text-[#c0392b]">{err}</p>}
        <div className="mt-1 flex gap-2">
          <Link href="/gacha/minigame/barista/dex" className="flex min-h-11 items-center rounded-full border-2 border-[#e8c9bb] bg-[#fff4ee]/95 px-5 text-sm font-extrabold shadow-[0_3px_0_#d9b4a4]">📖 図鑑</Link>
          <Link href="/gacha/minigame/barista/customers" className="flex min-h-11 items-center rounded-full border-2 border-[#e8c9bb] bg-[#fff4ee]/95 px-5 text-sm font-extrabold shadow-[0_3px_0_#d9b4a4]">🐾 お客様図鑑</Link>
          <button type="button" disabled={busy || !st} onClick={() => void start(true)} className="flex min-h-11 items-center rounded-full border-2 border-[#e8c9bb] bg-[#fff4ee]/95 px-5 text-sm font-extrabold shadow-[0_3px_0_#d9b4a4] active:translate-y-0.5 disabled:opacity-45">🧪 {st?.testPlay ? "テストのつづき" : "テストプレイ"}</button>
          {isAdmin && <Link href="/gacha/minigame/barista/admin" className="flex min-h-11 items-center rounded-full border-2 border-[#e8c9bb] bg-[#fff4ee]/95 px-5 text-sm font-extrabold shadow-[0_3px_0_#d9b4a4]">⚙️ 管理</Link>}
        </div>
      </div>
      {userOpen && st && <UserModal st={st} me={me} onClose={() => setUserOpen(false)} />}
    </Screen>
  );
}

// ---- 会話 ----
function Talk({ play, st, asked, setAsked, me, onExit, onNext }: { play: PublicPlay; st: BaristaState | null; asked: Asked[]; setAsked: (a: Asked[]) => void; me: Layer[] | null; onExit: () => void; onNext: () => void }) {
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const left = 3 - asked.length;
  const [userOpen, setUserOpen] = useState(false);
  async function ask(id: string) {
    if (busy) return;
    setBusy(true); setErr(null);
    const r = await callApi<Asked>("POST", "/api/gacha/barista/ask", { playId: play.playId, question: id });
    setBusy(false);
    if (r.ok) { playSfx("pop"); setAsked([...asked, { id: r.data.id, q: r.data.q, a: r.data.a, hint: r.data.hint ?? null }]); } else setErr(r.message);
  }
  const last = asked[asked.length - 1];
  return (
    <Screen>
      <SceneBox kind="counter"><MeBehindCounter layers={me} /></SceneBox>
      <CustomerFront sprite={play.customer.sprite} name={play.customer.name} />
      <div className={`absolute ${LEFT} top-3 flex items-center gap-2`}><BackBtn onClick={onExit} label="あとで続ける" /><Badge>質問 {asked.length}/3</Badge></div>
      <div className={`absolute ${RIGHT} top-3 flex items-center gap-2`}><GameBtn variant="sub" className="!min-h-10 !px-4 !text-xs" onClick={onNext}>SKIP ▶</GameBtn><UserBadge st={st} me={me} onClick={() => setUserOpen(true)} /></div>
      {userOpen && st && <UserModal st={st} me={me} onClose={() => setUserOpen(false)} />}
      <Bubble className="absolute left-[3%] top-[17%] max-w-[38vw]">
        <span className="mb-1 block text-xs text-[#a87866]">{play.customer.name} さん</span>
        {last ? <><span className="mb-1 block text-xs text-[#a87866]">「{last.q}」</span>{last.a}</> : play.intro.map((t, i) => <span key={i} className="block">{t}</span>)}
      </Bubble>
      <div className="absolute bottom-3 right-3 top-[4.5rem] flex w-[41vw] min-w-[15rem] flex-col gap-2">
        <Pill className="text-base">追加で質問しよう！（あと {left} 回）</Pill>
        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto pr-1">
          {play.questions.filter((q) => !asked.some((a) => a.id === q.id)).map((q) => (
            <button key={q.id} type="button" disabled={left <= 0 || busy} onClick={() => ask(q.id)} className="min-h-11 shrink-0 rounded-full border-2 border-[#e8c9bb] bg-[#fff4ee]/95 px-4 text-sm font-extrabold shadow-[0_3px_0_#d9b4a4] active:translate-y-0.5 disabled:opacity-40">{q.text}</button>
          ))}
        </div>
        {err && <p role="alert" className="rounded-xl bg-white/90 px-2 py-1 text-xs font-bold text-[#c0392b]">{err}</p>}
        <GameBtn onClick={onNext}>ドリンクを作る ▶</GameBtn>
      </div>
    </Screen>
  );
}

// ---- ドリンク作り（9工程） ----
const STEPS = ["ベース", "コーヒー豆", "挽き方", "抽出方法", "ミルク", "シロップ", "トッピング", "ラテアート", "その他の調整"] as const;
const TITLES = ["ベースを選ぼう", "コーヒー豆を選ぼう", "挽き方を選んで、豆をひこう", "抽出方法を選んで、いれよう", "ミルクを選んで、そそごう", "シロップを選ぼう", "トッピングを選ぼう", "ラテアートを選んで、えがこう", "仕上げの調整をしよう"];
const CAT_OF = ["base", "bean", "grind", "ext", "milk", "syrup", "topping", "art"] as const;
function Craft({ play, asked, catalog, rank, onExit, onDone, test = false }: { play: PublicPlay; asked: Asked[]; catalog: Catalog; rank: number; onExit: () => void; onDone: (r: BaristaResult, d: Drink, paint: Paint) => void; test?: boolean }) {
  const [step, setStep] = useState(0);
  const [d, setD] = useState<Drink>(NEW_DRINK());
  const [ops, setOps] = useState<Ops>({ grind: 0, art: 0, pour: 0 });
  const [paint, setPaint] = useState<Paint>(EMPTY_PAINT);
  const [t, setT] = useState({ ext: false, milk: false, art: false });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const taste = useMemo(() => computeTaste(d, catalog), [d, catalog]);
  const set = (p: Partial<Drink>) => setD((x) => ({ ...x, ...p }));
  const cold = isCold(d.base);
  const [lo, hi] = cold ? TEMP_RANGE.cold : TEMP_RANGE.hot;
  function pickBase(id: string) { const exts = extFor(id, catalog); set({ base: id, ext: exts.includes(d.ext) ? d.ext : exts[0], temp: id === "cold" ? 20 : 80 }); }
  const cat: Category | null = step < 8 ? CAT_OF[step] : null;
  const items = cat ? catalog[cat].filter((x) => (cat === "ext" ? extFor(d.base, catalog).includes(x.id) : cat === "art" && d.milk === "none" ? x.id === "none" : true)) : [];
  const canNext = (step !== 3 || t.ext) && (step !== 4 || d.milk === "none" || t.milk) && (step !== 7 || d.art === "none" || t.art);
  const picked = cat ? catalog[cat].find((x) => x.id === d[cat]) : null;
  async function serve() {
    if (busy) return; setBusy(true); setErr(null);
    const r = await callApi<BaristaResult>("POST", "/api/gacha/barista/finish", { playId: play.playId, drink: d, ops });
    setBusy(false);
    if (r.ok) onDone(r.data, d, paint); else setErr(r.message);
  }
  const artStep = step === 7 && d.art !== "none";
  const [who, setWho] = useState(false);
  return (
    <Screen>
      <SceneBox kind="cafe" dim={0.08}><CustomerAtCounter sprite={play.customer.sprite} name={play.customer.name} /></SceneBox>
      <div className={`absolute ${LEFT} top-3 flex items-center gap-2`}><BackBtn onClick={onExit} label="あとで続ける" /><Badge>{step + 1}/9</Badge>{test && <span className="rounded-full bg-[#e0457b] px-2.5 py-1 text-[11px] font-extrabold text-white">🧪 テスト（記録なし）</span>}</div>
      <div className="pointer-events-none absolute left-1/2 top-3 -translate-x-1/2"><Pill className="whitespace-nowrap">{TITLES[step]}</Pill></div>
      {/* 左端：お客さんのアイコン（タップで好みの詳細）と、聞いたことのチェックリスト */}
      <div className="absolute bottom-3 left-3 top-16 flex w-[21vw] min-w-[8.5rem] flex-col gap-2">
        <button type="button" onClick={() => setWho(true)} aria-label={`${play.customer.name}さんの詳しい情報`} className="flex shrink-0 items-center gap-2 rounded-2xl border-2 border-[#e8c9bb] bg-[#fff4ee]/95 p-1.5 text-left shadow-[0_3px_0_#d9b4a4] active:translate-y-0.5">
          <span className="relative h-11 w-11 shrink-0 overflow-hidden rounded-full border-2 border-[#e8c9bb] bg-[#fde9e2]"><Sprite n={play.customer.sprite} name="" className="absolute left-1/2 top-[6%] max-w-none -translate-x-1/2" style={{ width: "150%" }} /></span>
          <span className="min-w-0 text-xs font-extrabold leading-tight">{play.customer.name}<br /><span className="text-[10px] text-[#a87866]">タップで詳細</span></span>
        </button>
        <Panel className="min-h-0 flex-1 overflow-y-auto p-2">
          <p className="mb-1 text-[11px] font-extrabold">聞いたこと</p>
          {asked.length === 0 ? <p className="text-[11px]">質問はしませんでした</p> : (
            <ul className="flex flex-col gap-1.5">
              {asked.map((l) => {
                const h = l.hint, ok = !!h && taste[h.key] >= h.lo - 5 && taste[h.key] <= h.hi + 5;
                return (
                  <li key={l.id} className={`flex items-start gap-1 rounded-xl px-1.5 py-1 text-[11px] leading-snug ${ok ? "bg-[#e6f6e8]" : "bg-white/70"}`}>
                    <span aria-hidden className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border-2 text-[11px] font-extrabold ${h ? (ok ? "border-[#2f9e44] bg-[#2f9e44] text-white" : "border-[#c9a999] bg-white text-transparent") : "border-transparent"}`}>{h ? "✓" : "💬"}</span>
                    <span><b>{h ? `${TASTE_LABEL[h.key]}：${h.word}` : l.q}</b>{h ? null : <><br />{l.a}</>}<span className="sr-only">{h ? (ok ? "できました" : "まだです") : ""}</span></span>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
      </div>
      {who && <CustomerModal id={play.customer.id} onClose={() => setWho(false)} />}
      {/* 中：ドリンクと操作 */}
      <div className="absolute bottom-3 left-[calc(21vw+1.5rem)] top-16 flex w-[30vw] min-w-[10rem] flex-col gap-2">
        <div className="relative flex min-h-0 flex-1 items-center justify-center">
          {artStep ? <ArtPad key={d.art} kind={d.art} onResult={(s) => { setOps((o) => ({ ...o, art: s })); setT((x) => ({ ...x, art: true })); }} />
            : step === 2 ? <GrindPad onChange={(p) => setOps((o) => ({ ...o, grind: p }))} />
            : step === 3 ? <PourPad key="hot" kind="hot" touched={t.ext} onCommit={(p, pour) => { set({ extractPos: p }); setOps((o) => ({ ...o, pour: pour ?? 0 })); setT((x) => ({ ...x, ext: true })); }}>{(a) => <DrinkCup catalog={catalog} d={{ ...d, milk: "none", topping: "none" }} taste={computeTaste({ ...d, milk: "none", extractPos: a }, catalog)} level={a > 0 ? 0.06 + (a / 100) * 0.6 : 0} className="h-full w-auto" />}</PourPad>
            : step === 4 && d.milk !== "none" ? <PourPad key="milk" kind="milk" touched={t.milk} onCommit={(p) => { set({ milkPos: p }); setT((x) => ({ ...x, milk: true })); }}>{(a) => <DrinkCup catalog={catalog} d={{ ...d, topping: "none" }} taste={computeTaste({ ...d, milkPos: a }, catalog)} level={0.66 + (a / 100) * 0.2} className="h-full w-auto" />}</PourPad>
            : step === 6 && (d.topping === "choco" || d.topping === "cinnamon" || d.topping === "marshmallow") ? <ToppingPad key={d.topping} kind={d.topping} paint={paint} onPaint={setPaint} surface={surfaceColor(d, taste)} />
            : <DrinkCup catalog={catalog} d={d} taste={taste} paint={paint} showIce={step === 8} level={step < 3 ? 0 : d.milk !== "none" && step > 4 ? 0.86 : 0.66} className="h-full max-h-[34dvh] w-auto" />}
        </div>
        <Panel className="shrink-0 p-2">
          <MiniTaste taste={taste} />
        </Panel>
      </div>
      {/* 右：材料えらび */}
      <div className="absolute bottom-3 right-3 top-16 flex w-[37vw] min-w-[14rem] flex-col gap-2">
        <Panel className="flex min-h-0 flex-1 flex-col p-2">
          <div className="min-h-0 flex-1 overflow-y-auto">
            {cat && (
              <div className="grid grid-cols-3 gap-2">
                {items.map((x) => {
                  const locked = x.rank > rank, on = d[cat] === x.id;
                  return (
                    <button key={x.id} type="button" disabled={locked} onClick={() => { playSfx("tap"); if (cat === "base") pickBase(x.id); else if (cat === "milk") set({ milk: x.id, art: x.id === "none" ? "none" : d.art }); else set({ [cat]: x.id } as Partial<Drink>); }}
                      className={`relative flex min-h-[4.6rem] flex-col items-center justify-center gap-0.5 rounded-2xl border-2 px-1 py-1.5 text-center ${on ? "border-[#e9799f] bg-[#ffe3ec]" : "border-[#ecd5c9] bg-white/80"} ${locked ? "opacity-50" : "active:scale-95"}`}>
                      <span className="text-2xl" aria-hidden>{locked ? "🔒" : <ItemIcon emoji={x.emoji} />}</span>
                      <span className="text-[11px] font-extrabold leading-tight">{x.name}</span>
                      {locked && <span className="text-[10px]">ランク{x.rank}で</span>}
                      {on && <span aria-hidden className="absolute right-1 top-0.5 text-xs text-[#e9799f]">✔</span>}
                    </button>
                  );
                })}
              </div>
            )}
            {step === 8 && (
              <div className="flex flex-col gap-3 p-1">
                <div><p className="mb-1 text-xs font-extrabold">お砂糖</p><div className="grid grid-cols-3 gap-2">{(["なし", "ひとつ", "ふたつ"] as const).map((l, i) => <button key={l} type="button" onClick={() => set({ sugar: i as 0 | 1 | 2 })} className={`min-h-12 rounded-2xl border-2 text-sm font-extrabold ${d.sugar === i ? "border-[#e9799f] bg-[#ffe3ec]" : "border-[#ecd5c9] bg-white/80"}`}>{l}</button>)}</div></div>
                <div><label className="mb-1 block text-xs font-extrabold" htmlFor="temp">温度：{cold ? "アイス" : "ホット"}（{d.temp < 20 ? "とても冷たい" : d.temp < 46 ? "ひんやり" : d.temp < 65 ? "ぬるめ" : d.temp < 85 ? "あたたかい" : "あつあつ"}）</label>
                  <input id="temp" type="range" min={lo} max={hi} value={d.temp} onChange={(e) => set({ temp: Number(e.target.value) })} className="h-10 w-full touch-pan-x accent-[#e9799f]" /></div>
              </div>
            )}
            {cat === "art" && d.milk === "none" && <p className="mt-2 text-xs">ラテアートには、ミルクが必要です（ミルクの工程で選べます）。</p>}
          </div>
          {picked && step < 8 && <p className="mt-1 shrink-0 rounded-xl bg-white/70 px-2 py-1 text-[11px] font-bold"><ItemIcon emoji={picked.emoji} /> {picked.name}：{picked.note}</p>}
        </Panel>
        {err && <p role="alert" className="rounded-xl bg-white/90 px-2 py-1 text-xs font-bold text-[#c0392b]">{err}</p>}
        <div className="flex gap-2">
          {step > 0 && <GameBtn variant="sub" className="!px-4" onClick={() => setStep(step - 1)}>◀</GameBtn>}
          {step < 8 ? <GameBtn className="flex-1" disabled={!canNext} onClick={() => { playSfx("step"); setStep(step + 1); }}>つぎへ ▶</GameBtn> : <GameBtn className="flex-1" busy={busy} onClick={serve}>☕ お客さんに出す！</GameBtn>}
        </div>
      </div>
      <span className="sr-only">{STEPS[step]}</span>
    </Screen>
  );
}

const SHORT: Record<keyof Taste, string> = { sweet: "甘", bitter: "苦", acid: "酸", body: "コ", aroma: "香", milk: "ミ", temp: "温" };
function MiniTaste({ taste }: { taste: Taste }) {
  return (
    <div className="flex items-end justify-between gap-1" aria-label="いまのドリンクの味">
      {TASTE_KEYS.map((k) => (
        <div key={k} className="flex flex-1 flex-col items-center gap-0.5" title={`${TASTE_LABEL[k]} ${taste[k]}`}>
          <div className="relative h-8 w-full max-w-[1.1rem] overflow-hidden rounded-md bg-[#f1ddd2]"><div className="absolute inset-x-0 bottom-0 rounded-md bg-[#e9799f] transition-all" style={{ height: `${taste[k]}%` }} /></div>
          <span className="text-[10px] font-extrabold">{SHORT[k]}</span>
        </div>
      ))}
    </div>
  );
}
function TasteBars({ taste, target }: { taste: Taste; target?: Taste }) {
  return (
    <ul className="flex flex-col gap-1.5">
      {TASTE_KEYS.map((k) => (
        <li key={k} className="grid grid-cols-[4.2rem_1fr_1.8rem] items-center gap-2 text-xs">
          <span className="font-extrabold">{TASTE_LABEL[k]}</span>
          <span className="relative h-3 overflow-hidden rounded-full bg-[#f1ddd2]"><span className="absolute inset-y-0 left-0 rounded-full bg-[#e9799f] transition-all" style={{ width: `${taste[k]}%` }} />{target && <span className="absolute inset-y-0 w-1 bg-[#e8590c]" style={{ left: `calc(${target[k]}% - 2px)` }} title="お客さんの希望" />}</span>
          <span className="text-right tabular-nums">{taste[k]}</span>
        </li>
      ))}
      {target && <li className="text-[11px]">オレンジの線が、お客さんの希望です</li>}
    </ul>
  );
}

// ---- 結果（仕様の順番：飲む → 感想 → 満足度 → 詳細・良かった点・改善点 → 経験値・ランク → チケット → ホームへ） ----
function Result({ res, drink, paint, me, onHome, onAgain }: { res: BaristaResult; drink: Drink | null; paint?: Paint; me: Layer[] | null; onHome: () => void; onAgain: () => void }) {
  const e = res.eval;
  const rankUp = res.exp.rank > res.exp.prevRank;
  const pages = useMemo(() => ["drink", "comment", "sat", "detail", "exp", ...(rankUp ? ["rankup"] : []), "pay"] as const, [rankUp]);
  const [pi, setPi] = useState(0);
  const [line, setLine] = useState(0);
  const page = pages[pi];
  const last = pi === pages.length - 1;
  const go = () => { if (page === "comment" && line < e.comment.length - 1) { setLine(line + 1); playSfx("pop"); } else if (!last) { setPi(pi + 1); playSfx("tap"); } };
  useEffect(() => { if (page !== "drink") return; const t = setTimeout(() => setPi(1), 1900); return () => clearTimeout(t); }, [page]);
  useEffect(() => {
    if (page === "sat") playSfx(e.grade === "S" || e.grade === "A" ? "fanfare" : e.grade === "D" ? "miss" : "ok");
    if (page === "rankup") playSfx("levelup");
    if (page === "pay" && !res.test) { showTicketGet(res.tickets.total, "バリスタの給料"); if (res.newHigh) playSfx("record"); }
  }, [page, e.grade, res]);
  const showCustomer = page !== "detail" && page !== "rankup";
  return (
    <Screen>
      <SceneBox kind="counter" dim={page === "detail" || page === "rankup" ? 0.3 : 0}><MeBehindCounter layers={me} /></SceneBox>
      {showCustomer && <CustomerFront sprite={res.customer.sprite} name={res.customer.name} />}
      {!last && page !== "drink" && <div className={`absolute ${RIGHT} top-3`}><GameBtn variant="sub" className="!min-h-10 !px-4 !text-xs" onClick={() => { setPi(pages.length - 1); }}>SKIP ▶</GameBtn></div>}

      {page === "drink" && <div className="absolute inset-0 flex flex-col items-center justify-center"><Bubble className="gacha-pop text-center">{res.customer.name} さんが、ゆっくり飲んでいます… <span className="inline-block animate-bounce" aria-hidden>☕</span></Bubble>{drink && <ServedDrink d={drink} taste={e.taste} paint={paint} className="mt-20 h-[20dvh] w-auto drop-shadow" />}<p className="mt-2 rounded-full bg-white/80 px-3 py-1 text-xs font-bold">{res.drinkName}</p></div>}

      {page === "comment" && (
        <>
          <Bubble className="absolute left-[3%] top-[12%] max-w-[44vw]" onClick={go}><span className="mb-1 block text-xs text-[#a87866]">{res.customer.name} さん</span>{e.comment[line]}<span className="absolute bottom-1 right-3 text-xs" aria-hidden>▼</span></Bubble>
          <div className="absolute bottom-3 right-3"><GameBtn onClick={go}>つぎへ ▶</GameBtn></div>
        </>
      )}

      {page === "sat" && (
        <>
          <Bubble className="absolute left-[3%] top-[14%] max-w-[38vw]">「{e.bye}」</Bubble>
          <Panel className="gacha-pop absolute bottom-16 right-3 top-3 flex w-[40vw] min-w-[14rem] flex-col items-center justify-center gap-1 p-3 text-center">
            <p className="text-xs font-extrabold">満足度</p>
            <p className="text-7xl font-extrabold leading-none [text-shadow:0_3px_0_rgba(0,0,0,.08)]" style={{ color: GRADE_COL[e.grade] }}>{e.grade}</p>
            <p className="text-3xl font-extrabold">{e.satisfaction}<span className="text-base"> 点</span></p>
            {res.test ? <p className="text-[11px] font-bold">🧪 テストプレイなので、記録されません</p> : <>{res.newHigh && <p className="font-extrabold text-[#e0457b]">🏆 ハイスコア更新！</p>}
            <p className="text-[11px]">今日の最高 {res.best} 点／これまでの最高 {Math.max(res.prevHigh, e.satisfaction)} 点<br />{res.customer.name}さんは {res.visits} 回目の来店</p></>}
          </Panel>
          <div className="absolute bottom-3 right-3"><GameBtn onClick={go}>つぎへ ▶</GameBtn></div>
        </>
      )}

      {page === "detail" && (
        <>
          <Panel className="absolute bottom-16 left-3 top-3 w-[44vw] min-w-[15rem] overflow-y-auto p-3">
            <h2 className="mb-2 text-center text-sm font-extrabold">今回のドリンクの評価</h2>
            <TasteBars taste={e.taste} target={e.target} />
            <p className="mt-2 text-[11px]">希望との一致 {e.scores.match}／組み合わせ {e.scores.balance}／操作 {e.scores.operation}／見た目 {e.scores.art}</p>
          </Panel>
          <div className="absolute bottom-16 right-3 top-3 flex w-[48vw] min-w-[15rem] flex-col gap-2 overflow-y-auto">
            <Panel className="p-3"><h2 className="mb-1 text-sm font-extrabold">😊 良かった点</h2><ul className="flex flex-col gap-1 text-xs">{e.good.map((g, i) => <li key={i}>・{g}</li>)}</ul></Panel>
            <Panel className="p-3"><h2 className="mb-1 text-sm font-extrabold">💡 改善点</h2><ul className="flex flex-col gap-1 text-xs">{e.improve.map((g, i) => <li key={i}>・{g}</li>)}</ul></Panel>
          </div>
          <div className="absolute bottom-3 right-3"><GameBtn onClick={go}>つぎへ ▶</GameBtn></div>
        </>
      )}

      {page === "exp" && (
        <>
          <Panel className="gacha-pop absolute right-3 top-3 w-[44vw] min-w-[15rem] p-4">
            <h2 className="mb-2 text-center text-sm font-extrabold">⭐ 経験値とランク</h2>
            <p className="text-center text-3xl font-extrabold text-[#e0457b]">+{res.exp.gained}<span className="text-base"> EXP</span></p>
            {res.test && <p className="mt-1 text-center text-xs font-bold">🧪 テストプレイなので、経験値は増えません</p>}
            <p className="mt-2 text-center text-sm font-bold">ランク {res.exp.rank}：{res.exp.rankName}</p>
            <div className="my-1 h-3 overflow-hidden rounded-full bg-[#f1ddd2]"><div className="h-full rounded-full bg-[#e9799f]" style={{ width: res.exp.to === null ? "100%" : `${Math.min(100, ((res.exp.total - res.exp.from) / (res.exp.to - res.exp.from)) * 100)}%` }} /></div>
            <p className="text-center text-xs">{res.exp.to === null ? "最高ランクです！" : `次のランクまで あと ${res.exp.to - res.exp.total}`}</p>
          </Panel>
          <div className="absolute bottom-3 right-3"><GameBtn onClick={go}>つぎへ ▶</GameBtn></div>
        </>
      )}

      {page === "rankup" && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-4">
          <div className="gacha-pop rounded-md border-2 border-[#c45b80] bg-gradient-to-b from-[#f7a8c0] to-[#e9799f] px-10 py-2 text-2xl font-extrabold text-white shadow-[0_4px_0_#c45b80] [text-shadow:0_2px_0_#c45b80]">ランクアップ！</div>
          <div className="gacha-pop flex h-28 w-28 flex-col items-center justify-center rounded-full border-4 border-[#d9b25e] bg-[#fff8e6] shadow-[0_0_24px_#ffe08a]"><span className="text-3xl" aria-hidden>☕</span><span className="text-lg font-extrabold">Rank {res.exp.rank}</span></div>
          <p className="rounded-full bg-white/90 px-4 py-1 text-base font-extrabold">{res.exp.rankName}</p>
          <ul className="flex max-w-[80vw] flex-wrap justify-center gap-1.5">{res.unlocked.map((u) => <li key={u.cat + u.id} className="rounded-full border-2 border-[#e8c9bb] bg-[#fff4ee] px-3 py-1 text-xs font-extrabold"><ItemIcon emoji={u.emoji} /> {u.name}</li>)}</ul>
          <Pill>{res.unlocked.length > 0 ? "新しい材料が解放されました！" : "がんばりがみとめられました！"}</Pill>
          <GameBtn onClick={go}>つぎへ ▶</GameBtn>
        </div>
      )}

      {page === "pay" && (
        <>
          <Panel className="gacha-pop absolute right-3 top-3 flex w-[44vw] min-w-[15rem] flex-col items-center gap-1 p-4 text-center">
            <h2 className="text-sm font-extrabold">今回の給料</h2>
            <p className="text-3xl font-extrabold text-[#e0457b]">🎫 {res.tickets.total} 枚</p>
            {res.test ? <p className="text-xs font-bold">🧪 テストプレイなので、チケットはもらえません</p> : <p className="text-xs">基本給 {res.tickets.base} ＋ 満足度ボーナス {res.tickets.bonus}</p>}
            <p className="text-xs">いまのチケット {res.balance.toLocaleString("ja-JP")} 枚</p>
          </Panel>
          <div className="absolute bottom-3 right-3 flex w-[44vw] min-w-[15rem] flex-col gap-2">
            <GameBtn onClick={onHome}>Risyu+ ホームへ戻る</GameBtn>
            <GameBtn variant="sub" onClick={onAgain}>バリスタEverydayのトップへ</GameBtn>
          </div>
        </>
      )}
    </Screen>
  );
}
