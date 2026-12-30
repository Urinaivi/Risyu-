import {
  TASTE_KEYS, TASTE_LABEL, findItem, gaugePrecision, computeTaste, gradeOf,
  type Drink, type Grade, type Ops, type Taste, type TasteKey,
} from "../../lib/gacha/barista";

// バリスタEveryday：お客さん・気分・会話・感想・採点（サーバー専用。お客さんの「ひみつの好み」を画面に送らないため）

type T7 = [number, number, number, number, number, number, number];   // 甘さ 苦味 酸味 コク 香り ミルク感 温度
const toTaste = (a: T7): Taste => ({ sweet: a[0], bitter: a[1], acid: a[2], body: a[3], aroma: a[4], milk: a[5], temp: a[6] });
export type Customer = { sprite: number; id: string; name: string; emoji: string; lead: string; hello: string; base: Taste; q: string; a: string; bye: [string, string] };
const SPRITES = [2, 1, 0, 5, 9, 7, 0, 1, 6, 2, 4, 0, 3, 7, 4, 4, 6, 2, 5, 9, 3, 0, 8, 9];   // お客さんの絵（0うさぎ 1くま 2ねこ 3ペンギン 4きつね 5パンダ 6ひつじ 7しか 8かえる 9りす）
let nth = 0;
const C = (id: string, name: string, emoji: string, lead: string, hello: string, base: T7, q: string, a: string, bye: [string, string]): Customer => ({ sprite: SPRITES[nth++ % SPRITES.length], id, name, emoji, lead, hello, base: toTaste(base), q, a, bye });

export const CUSTOMERS: Customer[] = [
  C("mina", "ミナ", "🐱", "うーん、", "こんにちはにゃ。おじゃまします", [55, 30, 25, 45, 50, 55, 80], "好きなおやつは？", "チーズケーキ！ こってり系が好きなの", ["ごちそうさま！ また来るにゃ", "うーん、また今度ためしてみるにゃ…"]),
  C("kenta", "ケンタ", "🧑‍💻", "そうですね、", "どうも。いつもの席、空いてます？", [20, 70, 20, 60, 45, 15, 85], "お仕事は何を？", "プログラマーです。夜ふかしが続いてて…ガツンと目が覚めるやつが好きです", ["最高でした。また明日も来ます", "ありがとう。次は期待してます"]),
  C("haruka", "ハルカ", "👩‍🏫", "えっとね、", "こんにちは。ひと息つきに来ました", [45, 25, 45, 30, 65, 40, 70], "好きなお花は？", "ラベンダーとか、ふんわりいい香りのものが好きです", ["とっても素敵な時間でした。ありがとう", "ごちそうさま。また来ますね"]),
  C("taro", "タロウ", "👴", "ふむ、", "やあ、今日も邪魔するよ", [15, 55, 30, 70, 40, 20, 90], "昔から飲んでいるのは？", "昔ながらの、どっしり濃いやつだね。軽いのは物足りなくてね", ["うまかった。ごちそうさん", "ふむ…年寄りには、ちと難しかったな"]),
  C("yuki", "ユキ", "👧", "あのね、", "こ、こんにちは！ はじめてのおみせです", [75, 10, 10, 35, 40, 75, 60], "苦いのは平気？", "にがいのはニガテ…あまくてミルクたっぷりがいい！", ["おいしかった！ ありがとう！", "ちょっと、にがかったかも…"]),
  C("ryo", "リョウ", "🏃", "よし、", "ちわっす！ ランニング帰りです", [30, 40, 50, 30, 55, 20, 25], "運動のあとは？", "さっぱりしたのが飲みたいな。冷たくて酸味があるとサイコー", ["生き返った！ また走ってくる！", "うーん、もうちょい爽やかなのがよかったな"]),
  C("sakura", "サクラ", "🌸", "ふふ、", "こんにちは。春みたいな気分なんです", [50, 20, 55, 25, 75, 45, 65], "好きな季節は？", "春です。華やかで明るい香りのものが好き", ["とっても春らしい味でした", "ありがとう。次は、もっと華やかだとうれしいな"]),
  C("daichi", "ダイチ", "🧔", "ああ、", "いらっしゃい…じゃなくて、お邪魔します", [25, 60, 20, 75, 50, 30, 85], "好きな食べ物は？", "焼き肉だな。濃くて重たいのが好きだ", ["うまい。しっかり飲み応えがあった", "ちょっと軽すぎたかな"]),
  C("noa", "ノア", "🧑‍🎨", "えへへ、", "こんにちは〜。インスピレーションを探してます", [40, 25, 60, 30, 80, 25, 70], "色でいうと？", "明るい黄色みたいな、フルーティで香り高いのが好き", ["アイデアが湧いてきた！ ありがとう", "ふむ…次はもっと香りがほしいな"]),
  C("emi", "エミ", "👩‍💼", "そうねえ、", "ふう、お疲れさまです。ひと休みさせて", [35, 45, 30, 50, 55, 50, 85], "午後の気分は？", "ほっとしたいわ。ミルクでまるくなると落ち着くの", ["元気が出たわ。ありがとう", "ごちそうさま。ちょっと惜しかったわね"]),
  C("hiro", "ヒロ", "🧑‍🍳", "なるほど、", "どうも。同業者として勉強しに来ました", [20, 50, 40, 55, 70, 15, 80], "コーヒーの楽しみ方は？", "豆の個性を味わいたいから、ミルクは入れないことが多いよ", ["勉強になりました。いい仕事です", "ふむ、もう一工夫ほしいところだね"]),
  C("mio", "ミオ", "🎀", "ねえねえ、", "こんにちは〜！ 今日はごほうびの日なの", [85, 10, 15, 40, 45, 80, 65], "好きなスイーツは？", "パフェ！ とにかく甘くてふわふわが大好き", ["しあわせ〜！ また来る！", "うーん、もっと甘くしてほしかったな"]),
  C("sho", "ショウ", "🧑‍🎓", "えっと、", "こんにちは。レポートの息抜きです", [30, 55, 35, 45, 50, 20, 80], "勉強中は何を？", "眠気覚ましに、苦めでしゃきっとするのを飲んでるよ", ["頭がすっきりした。ありがとう", "うーん、もう少し目が覚めるのがよかった"]),
  C("kaede", "カエデ", "🍁", "ええ、", "いらっしゃいませ…いえ、おじゃまします", [40, 35, 30, 60, 60, 45, 90], "好きな季節は？", "秋ですね。あたたかくて、こっくりした味が好きです", ["心まで温まりました", "もう少し、あたたかいほうが好みかしら"]),
  C("ten", "テン", "🧢", "おう、", "ちーっす！ 今日もがんばるぞ", [60, 40, 20, 50, 40, 35, 55], "今日の予定は？", "ライブ！ 声を出すからのどにやさしい、ぬるめがいいんだ", ["バッチリ！ ライブ最高にいけるぜ", "うーん、ちょっとのどにきたかも"]),
  C("riko", "リコ", "🦊", "ふふん、", "こんにちは。通りがかりに来ちゃった", [50, 20, 70, 20, 70, 20, 30], "冷たいの好き？", "うん、さっぱりフルーティな冷たいのがいいな", ["さわやか〜！ また来るね", "うーん、もっとフルーティがよかった"]),
  C("gen", "ゲン", "🧓", "ほっほ、", "こんにちは。孫におすすめされてな", [45, 30, 20, 55, 45, 60, 75], "孫はなんと？", "『やさしいミルク入りがおいしいよ』と言うとったな", ["うまかった。孫にも教えるぞ", "ふむ…孫の言うほどではなかったかのう"]),
  C("anna", "アンナ", "👩‍🎤", "ねえ、", "ハロー。今日はちょっと刺激がほしいの", [20, 65, 40, 65, 65, 10, 80], "刺激的なのは？", "ビターで香りが強いほど燃えるわ。甘いのは気分じゃない", ["最高。ゾクゾクしたわ", "ちょっと物足りなかったかな"]),
  C("kou", "コウ", "🧑‍🔧", "おう、", "お疲れ。仕事前にいっぱいたのむわ", [35, 50, 25, 60, 40, 40, 90], "仕事前の一杯は？", "しっかり目が覚めて、腹にたまるコクのあるやつだな", ["気合い入った。ありがとな", "もうちょいパンチがほしかったな"]),
  C("lily", "リリー", "🧚", "うふふ、", "こんにちは。森からおさんぽしてきたの", [65, 15, 40, 30, 85, 55, 60], "好きな香りは？", "お花とフルーツ。うっとりする香りが好きなの", ["夢みたい。ありがとう", "香りがもうすこし、ほしかったな"]),
  C("shun", "シュン", "🧑‍🚀", "了解、", "こんにちは。宇宙みたいに広い気分です", [25, 45, 45, 45, 60, 30, 70], "好きな食べ物は？", "うーん、バランスの取れた、クセのないものが好きです", ["完璧でした。通信終了、ありがとう", "ふむ、バランスの調整が必要ですね"]),
  C("nana", "ナナ", "🐰", "えへへ、", "こんにちは〜。ぽかぽかしたいな", [70, 15, 20, 45, 50, 70, 80], "好きな飲み物は？", "ホットミルクみたいな、あまくてぽかぽかするやつ", ["ぽかぽか！ しあわせ", "ちょっとさびしい味だったかも…"]),
  C("kai", "カイ", "🏄", "うぃっす、", "ちわー。海帰りでのど乾いたっす", [35, 30, 55, 25, 55, 15, 15], "海の帰りは？", "冷たくて酸っぱめのが最高なんすよ", ["うまっ！ また来るっす", "うーん、もっと冷たいのがよかったっす"]),
  C("mei", "メイ", "📚", "ええと、", "こんにちは。本を読みに来ました", [40, 30, 30, 55, 60, 45, 85], "読書のおともは？", "香りがよくて、ゆっくり飲めるものがいいですね", ["いい読書時間になりました", "もう少し、ゆったりした味だと嬉しいです"]),
];

export type Mood = { id: string; vague: string; text: string; d: Partial<Taste> };
export const MOODS: Mood[] = [
  { id: "tired", vague: "今日はなんだか、へとへとで…", text: "ずっと忙しくて、くたくたなんです。ほっとする、あまいものがほしいです", d: { sweet: 15, body: 10, bitter: -5 } },
  { id: "sleepy", vague: "ふあぁ…ねむい…", text: "ぜんぜん眠れなくて…ガツンと目が覚めるやつをお願いします", d: { bitter: 20, body: 10, aroma: 5, sweet: -10 } },
  { id: "reward", vague: "今日はちょっといいことがあって", text: "がんばった自分にごほうびなんです。とびきり甘いのがいいな", d: { sweet: 25, milk: 15, body: 8 } },
  { id: "nervous", vague: "このあと、ちょっと緊張する予定が…", text: "このあと大事な予定があるんです。いい香りで気持ちを落ち着けたいです", d: { aroma: 15, acid: -5, bitter: -8 } },
  { id: "hot", vague: "外、すごく暑かったです…", text: "暑くて暑くて！ 冷たいのが飲みたいです", d: { temp: -50 } },
  { id: "cold", vague: "今日は冷えますね…", text: "寒くて凍えそう。あつあつのが飲みたいです", d: { temp: 25 } },
  { id: "happy", vague: "なんだか今日は、うきうきしてます", text: "気分がいいんです！ 明るくて華やかな味がいいな", d: { aroma: 10, acid: 12, sweet: 5 } },
  { id: "sad", vague: "ちょっとしょんぼりしてて…", text: "ちょっと落ち込んでて…やさしくて甘い味に、なぐさめてほしいです", d: { sweet: 18, milk: 18, body: 6 } },
  { id: "focus", vague: "これから集中したいんです", text: "ここから集中したいので、すっきり苦めでお願いします", d: { bitter: 15, aroma: 10, sweet: -8 } },
  { id: "relax", vague: "今日はのんびりしたい気分です", text: "のんびりまったりしたくて。まろやかでコクのあるのがいいな", d: { milk: 12, body: 8 } },
];
export const findCustomer = (id: string) => CUSTOMERS.find((c) => c.id === id);
export const findMood = (id: string) => MOODS.find((m) => m.id === id);

const clamp = (v: number) => Math.min(100, Math.max(0, Math.round(v)));
/** お客さんの、今日の希望の味（基本の好み + その日の気分） */
export function targetOf(c: Customer, m: Mood): Taste {
  const t = { ...c.base };
  for (const k of TASTE_KEYS) t[k] = clamp(t[k] + (m.d[k] ?? 0));
  if (m.id === "hot") t.temp = Math.min(t.temp, 25);
  return t;
}

// ---- 質問 ----
export type Question = { id: string; text: string; personal?: boolean };
export const FIXED_QUESTIONS: Question[] = [
  { id: "mood", text: "今日は、どんな一日でしたか？" },
  { id: "sweet", text: "甘さは、どのくらいが好きですか？" },
  { id: "bitter", text: "苦味は、どうですか？" },
  { id: "temp", text: "あたたかいのと冷たいの、どちらにしますか？" },
  { id: "milk", text: "ミルクは、入れますか？" },
  { id: "aroma", text: "香りは、大事にしていますか？" },
];
export const questionsFor = (c: Customer): Question[] => [...FIXED_QUESTIONS, { id: "personal", text: c.q, personal: true }];
const pick = (v: number, lines: [number, string][]) => lines.find(([lim]) => v < lim)![1];
export function answerOf(c: Customer, m: Mood, qid: string): string | null {
  const t = targetOf(c, m);
  switch (qid) {
    case "mood": return m.text;
    case "sweet": return pick(t.sweet, [[25, "甘くないほうがいいですね"], [50, "ほんのり甘いくらいがちょうどいいです"], [75, "しっかり甘めが好きです"], [101, "とびきり甘いのがいいです！"]]);
    case "bitter": return pick(t.bitter, [[25, "にがいのは、あまり得意じゃないです"], [50, "ほんの少し、ほろ苦いくらいなら"], [75, "しっかり苦いのが好きですね"], [101, "ガツンと苦いのがいいです"]]);
    case "temp": return pick(t.temp, [[25, "冷たいのがいいです。氷たっぷりで"], [50, "ひんやり、ぬるめがいいかな"], [75, "あたたかいのをお願いします"], [101, "あつあつのがいいです"]]);
    case "milk": return pick(t.milk, [[15, "ミルクは入れず、そのままで"], [40, "ほんの少しだけ、入れてほしいです"], [65, "ミルクたっぷりがいいですね"], [101, "ミルクの味がしっかりするくらいがいい！"]]);
    case "aroma": return pick(t.aroma, [[40, "香りは、そこまでこだわりません"], [65, "いい香りだと、うれしいです"], [101, "香りが大好きです！ 華やかだと最高です"]]);
    case "personal": return c.a;
    default: return null;
  }
}
export const leadOf = (c: Customer, text: string) => `${c.lead}${text}`;

// ---- 採点 ----
const W: Record<TasteKey, number> = { sweet: 1, bitter: 1, acid: 1, body: 1, aroma: 0.8, milk: 1, temp: 1.2 };
const PRECIOUS = ["bluemountain", "geisha"];
export type Evaluation = {
  taste: Taste; target: Taste; diffs: Taste;
  scores: { match: number; balance: number; operation: number; art: number; completeness: number };
  satisfaction: number; grade: Grade; exp: number; clashes: string[];
  good: string[]; improve: string[]; comment: string[]; bye: string;
};
export function evaluate(c: Customer, m: Mood, d: Drink, ops: Ops): Evaluation {
  const taste = computeTaste(d), target = targetOf(c, m);
  const diffs = {} as Taste; let wsum = 0, dsum = 0;
  for (const k of TASTE_KEYS) { diffs[k] = taste[k] - target[k]; dsum += W[k] * Math.abs(diffs[k]); wsum += W[k]; }
  const match = Math.max(0, Math.round(100 - (dsum / wsum) * 1.6));
  // 組み合わせ・バランス
  const clashes: string[] = []; let pen = 0;
  const add = (p: number, t: string) => { pen += p; clashes.push(t); };
  if (d.milk === "soy" && ["ethiopia", "kenya", "geisha"].includes(d.bean) && d.temp >= 60) add(20, "酸味の強い豆と豆乳は、分離しやすい組み合わせです");
  if (PRECIOUS.includes(d.bean) && ["caramel", "brownsugar", "kuromitsu"].includes(d.syrup)) add(12, "繊細な豆の香りが、濃いシロップで消えてしまいました");
  if (taste.sweet > 90) add(10, "甘さが強すぎて、味がぼやけています");
  if (taste.bitter > 90) add(10, "苦味が強すぎて、ほかの味が感じられません");
  if (d.syrup !== "none" && d.sugar > 0 && d.topping !== "none") add(8, "甘いものを重ねすぎて、くどくなりました");
  const balance = Math.max(0, 100 - pen);
  // 操作
  const parts = [Math.min(100, Math.max(0, ops.grind)), gaugePrecision(d.extractPos)];
  if (d.milk !== "none") parts.push(gaugePrecision(d.milkPos));
  const operation = Math.round(parts.reduce((a, b) => a + b, 0) / parts.length);
  const artKind = d.art;
  const art = artKind === "none" ? 70 : Math.min(100, Math.round(Math.min(100, Math.max(0, ops.art)) * 0.9 + ({ heart: 4, rosetta: 8, tulip: 11, swan: 15 } as Record<string, number>)[artKind]));
  const completeness = Math.round((operation + art + balance) / 3);
  const satisfaction = Math.min(100, Math.round(0.6 * match + 0.15 * balance + 0.15 * operation + 0.1 * art));
  const grade = gradeOf(satisfaction);
  const exp = Math.round(0.6 * satisfaction + 0.4 * completeness);

  // 良かった点・改善点
  const good: string[] = [], improve: string[] = [];
  const close = TASTE_KEYS.filter((k) => Math.abs(diffs[k]) <= 8);
  if (close.length) good.push(`${close.map((k) => TASTE_LABEL[k]).join("・")}が、お客さんの希望にぴったりでした`);
  if (operation >= 85) good.push("ゲージの操作が丁寧で、きれいに仕上がりました");
  if (artKind !== "none" && art >= 80) good.push("ラテアートがとてもきれいでした");
  if (clashes.length === 0) good.push("材料の組み合わせがよく合っていました");
  const ADV: Record<TasteKey, [string, string]> = {
    sweet: ["甘さをもう少し足してみよう（シロップや砂糖）", "甘さをおさえてみよう"],
    bitter: ["苦味を足してみよう（細挽き・抽出ゲージを右へ）", "苦味をおさえてみよう（粗挽き・ミルク）"],
    acid: ["酸味を足してみよう（エチオピアやケニア・抽出を短めに）", "酸味をおさえてみよう（深めの豆・抽出を長めに）"],
    body: ["コクを足してみよう（マンデリン・フレンチプレス）", "コクをおさえて、軽くしてみよう"],
    aroma: ["香りを足してみよう（香りの強い豆・サイフォン）", "香りをおさえてみよう"],
    milk: ["ミルクを増やしてみよう（種類や注ぐ量）", "ミルクを減らしてみよう"],
    temp: ["もう少しあたたかく（温度ゲージ）", "もう少し冷たく（温度ゲージ・アイスベース）"],
  };
  for (const k of [...TASTE_KEYS].sort((a, b) => Math.abs(diffs[b]) - Math.abs(diffs[a]))) {
    if (Math.abs(diffs[k]) >= 18 && improve.length < 3) improve.push(`${TASTE_LABEL[k]}が${diffs[k] < 0 ? "足りませんでした。" : "強すぎました。"}${ADV[k][diffs[k] < 0 ? 0 : 1]}`);
  }
  for (const x of clashes) improve.push(x);
  if (operation < 60) improve.push("ゲージは、緑の「ちょうどいい」ゾーンで止めると、きれいに仕上がります");
  if (artKind !== "none" && art < 50) improve.push("ラテアートは、お手本の線をゆっくりなぞると上手にできます");
  if (improve.length === 0) improve.push("ほとんど完璧です！ この調子で、いろんな材料にも挑戦してみよう");

  // 感想（作ったドリンクと、かならず合うように）
  const bean = findItem("bean", d.bean)!, ext = findItem("ext", d.ext)!, milk = findItem("milk", d.milk)!;
  const head: Record<Grade, string> = {
    S: "…！ なにこれ、最高です！ 思っていた以上です！", A: "おいしい！ すごく好みの味です！", B: "うん、おいしいです。", C: "んー、ちょっと思っていたのと違うかな…。", D: "うっ…これは、ちょっと残念です…。",
  };
  const comment = [c.lead + head[grade]];
  comment.push(`${bean.name}を${ext.name}で淹れたんですね。${taste.aroma >= 55 ? "香りがふわっと広がります。" : taste.body >= 55 ? "しっかりした味わいです。" : "すっきりした味わいです。"}`);
  if (d.milk !== "none") comment.push(`${milk.name}の口当たりが${taste.milk >= 55 ? "やさしくて、ミルクの存在感がありますね。" : "ほんのり感じられます。"}`);
  const worst = [...TASTE_KEYS].sort((a, b) => Math.abs(diffs[b]) - Math.abs(diffs[a]))[0];
  const SAY: Record<TasteKey, [string, string]> = {
    sweet: ["もう少し甘いと、うれしかったな。", "ちょっと甘さが強めでしたね。"], bitter: ["苦味は、少し物足りなかったかな。", "苦味が強めでした。"],
    acid: ["もう少し酸味がほしかったです。", "酸味が、ちょっと強めでしたね。"], body: ["もう少しコクがあると嬉しかったです。", "ちょっと重たい感じがしました。"],
    aroma: ["香りが、もう少しほしかったです。", "香りが強すぎたかも。"], milk: ["ミルクの感じが、もう少しほしかったな。", "ミルクが多めでしたね。"],
    temp: [d.temp < 50 && !(d.base === "cold") ? "もう少し、あたたかいほうが好みです。" : "もう少しあたたかいと、うれしかったな。", "もう少し冷たいほうが好みでした。"],
  };
  comment.push(Math.abs(diffs[worst]) < 14 ? "味のバランスが、私の気分にぴったりでした。" : SAY[worst][diffs[worst] < 0 ? 0 : 1]);
  if (artKind !== "none") comment.push(art >= 80 ? "ラテアートも素敵で、飲むのがもったいないくらい。" : art >= 50 ? "ラテアート、かわいいですね。" : "ラテアートは少しくずれちゃったけど、愛嬌ですね。");
  return { taste, target, diffs, scores: { match, balance, operation, art, completeness }, satisfaction, grade, exp, clashes, good, improve, comment, bye: c.bye[grade === "S" || grade === "A" || grade === "B" ? 0 : 1] };
}
