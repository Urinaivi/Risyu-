import {
  TASTE_KEYS, TASTE_LABEL, findItem, gaugePrecision, computeTaste, gradeOf,
  type Catalog, type Drink, type Grade, type Ops, type Taste, type TasteKey,
} from "../../lib/gacha/barista";
import type { PersonaId } from "../../lib/gacha/barista-persona";
import { headOf, leadOf, sayAll, seeded, withTail, type Part, type Voice } from "./barista-speech";

// バリスタEveryday：お客さん・気分・会話・感想・採点（サーバー専用。お客さんの「ひみつの好み」を画面に送らないため）

type T7 = [number, number, number, number, number, number, number];   // 甘さ 苦味 酸味 コク 香り ミルク感 温度
const toTaste = (a: T7): Taste => ({ sweet: a[0], bitter: a[1], acid: a[2], body: a[3], aroma: a[4], milk: a[5], temp: a[6] });
export type Customer = { sprite: number; id: string; name: string; emoji: string; persona: PersonaId; tail: string; hello: string; base: Taste; q: string; a: string; bye: [string, string] };
export const SPRITE_COUNT = 20;   // public/barista/c0〜c19.png
const SPRITES = [2, 1, 0, 5, 9, 7, 0, 1, 6, 2, 4, 0, 3, 7, 4, 4, 6, 2, 5, 9, 3, 0, 8, 9];   // お客さんの絵（0うさぎ 1くま 2ねこ 3ペンギン 4きつね 5パンダ 6ひつじ 7しか 8かえる 9りす）
let nth = 0;
const C = (id: string, name: string, emoji: string, persona: PersonaId, tail: string, hello: string, base: T7, q: string, a: string, bye: [string, string]): Customer => ({ sprite: SPRITES[nth++ % SPRITES.length], id, name, emoji, persona, tail, hello, base: toTaste(base), q, a, bye });
const N = (sprite: number, id: string, name: string, emoji: string, persona: PersonaId, tail: string, hello: string, base: T7, q: string, a: string, bye: [string, string]): Customer => ({ sprite, id, name, emoji, persona, tail, hello, base: toTaste(base), q, a, bye });

export const CUSTOMERS: Customer[] = [
  C("mina", "ミナ", "🐱", "dreamy", "にゃ", "こんにちは。おじゃまします", [55, 30, 25, 45, 50, 55, 80], "好きなおやつは？", "チーズケーキ！ こってり系が好きなの", ["ごちそうさま！ また来るね", "うーん、また今度ためしてみるね…"]),
  C("kenta", "ケンタ", "🧑‍💻", "boy", "クマ", "どうも。いつもの席、空いてます？", [20, 70, 20, 60, 45, 15, 85], "お仕事は何を？", "プログラマーです。夜ふかしが続いてて…ガツンと目が覚めるやつが好きです", ["最高でした。また明日も来ます", "ありがとう。次は期待してます"]),
  C("haruka", "ハルカ", "👩‍🏫", "kind", "ぴょん", "こんにちは。ひと息つきに来ました", [45, 25, 45, 30, 65, 40, 70], "好きなお花は？", "ラベンダーとか、ふんわりいい香りのものが好きです", ["とっても素敵な時間でした。ありがとう", "ごちそうさま。また来ますね"]),
  C("taro", "タロウ", "👴", "elder", "パン", "やあ、今日も邪魔するよ", [15, 55, 30, 70, 40, 20, 90], "昔から飲んでいるのは？", "昔ながらの、どっしり濃いやつだね。軽いのは物足りなくてね", ["うまかった。ごちそうさん", "ふむ…年寄りには、ちと難しかったな"]),
  C("yuki", "ユキ", "👧", "shy", "リス", "こ、こんにちは！ はじめてのおみせです", [75, 10, 10, 35, 40, 75, 60], "苦いのは平気？", "にがいのはニガテ…あまくてミルクたっぷりがいい！", ["おいしかった！ ありがとう！", "ちょっと、にがかったかも…"]),
  C("ryo", "リョウ", "🏃", "genki", "シカ", "ちわっす！ ランニング帰りです", [30, 40, 50, 30, 55, 20, 25], "運動のあとは？", "さっぱりしたのが飲みたいな。冷たくて酸味があるとサイコー", ["生き返った！ また走ってくる！", "うーん、もうちょい爽やかなのがよかったな"]),
  C("sakura", "サクラ", "🌸", "ojou", "うさ", "こんにちは。春みたいな気分なんです", [50, 20, 55, 25, 75, 45, 65], "好きな季節は？", "春です。華やかで明るい香りのものが好き", ["とっても春らしい味でした", "ありがとう。次は、もっと華やかだとうれしいな"]),
  C("daichi", "ダイチ", "🧔", "boy", "ガオ", "いらっしゃい…じゃなくて、お邪魔します", [25, 60, 20, 75, 50, 30, 85], "好きな食べ物は？", "焼き肉だな。濃くて重たいのが好きだ", ["うまい。しっかり飲み応えがあった", "ちょっと軽すぎたかな"]),
  C("noa", "ノア", "🧑‍🎨", "dreamy", "めぇ", "こんにちは〜。インスピレーションを探してます", [40, 25, 60, 30, 80, 25, 70], "色でいうと？", "明るい黄色みたいな、フルーティで香り高いのが好き", ["アイデアが湧いてきた！ ありがとう", "ふむ…次はもっと香りがほしいな"]),
  C("emi", "エミ", "👩‍💼", "aneki", "にゃん", "ふう、お疲れさまです。ひと休みさせて", [35, 45, 30, 50, 55, 50, 85], "午後の気分は？", "ほっとしたいわ。ミルクでまるくなると落ち着くの", ["元気が出たわ。ありがとう", "ごちそうさま。ちょっと惜しかったわね"]),
  C("hiro", "ヒロ", "🧑‍🍳", "cool", "コン", "どうも。同業者として勉強しに来ました", [20, 50, 40, 55, 70, 15, 80], "コーヒーの楽しみ方は？", "豆の個性を味わいたいから、ミルクは入れないことが多いよ", ["勉強になりました。いい仕事です", "ふむ、もう一工夫ほしいところだね"]),
  C("mio", "ミオ", "🎀", "genki", "ぴょこ", "こんにちは〜！ 今日はごほうびの日なの", [85, 10, 15, 40, 45, 80, 65], "好きなスイーツは？", "パフェ！ とにかく甘くてふわふわが大好き", ["しあわせ〜！ また来る！", "うーん、もっと甘くしてほしかったな"]),
  C("sho", "ショウ", "🧑‍🎓", "kind", "ペン", "こんにちは。レポートの息抜きです", [30, 55, 35, 45, 50, 20, 80], "勉強中は何を？", "眠気覚ましに、苦めでしゃきっとするのを飲んでるよ", ["頭がすっきりした。ありがとう", "うーん、もう少し目が覚めるのがよかった"]),
  C("kaede", "カエデ", "🍁", "ojou", "", "いらっしゃいませ…いえ、おじゃまします", [40, 35, 30, 60, 60, 45, 90], "好きな季節は？", "秋ですね。あたたかくて、こっくりした味が好きです", ["心まで温まりました", "もう少し、あたたかいほうが好みかしら"]),
  C("ten", "テン", "🧢", "genki", "コンコン", "ちーっす！ 今日もがんばるぞ", [60, 40, 20, 50, 40, 35, 55], "今日の予定は？", "ライブ！ 声を出すからのどにやさしい、ぬるめがいいんだ", ["バッチリ！ ライブ最高にいけるぜ", "うーん、ちょっとのどにきたかも"]),
  C("riko", "リコ", "🦊", "tsun", "コン", "こんにちは。通りがかりに来ちゃった", [50, 20, 70, 20, 70, 20, 30], "冷たいの好き？", "うん、さっぱりフルーティな冷たいのがいいな", ["さわやか〜！ また来るね", "うーん、もっとフルーティがよかった"]),
  C("gen", "ゲン", "🧓", "elder", "", "こんにちは。孫におすすめされてな", [45, 30, 20, 55, 45, 60, 75], "孫はなんと？", "『やさしいミルク入りがおいしいよ』と言うとったな", ["うまかった。孫にも教えるぞ", "ふむ…孫の言うほどではなかったかのう"]),
  C("anna", "アンナ", "👩‍🎤", "aneki", "", "ハロー。今日はちょっと刺激がほしいの", [20, 65, 40, 65, 65, 10, 80], "刺激的なのは？", "ビターで香りが強いほど燃えるわ。甘いのは気分じゃない", ["最高。ゾクゾクしたわ", "ちょっと物足りなかったかな"]),
  C("kou", "コウ", "🧑‍🔧", "boy", "", "お疲れ。仕事前にいっぱいたのむわ", [35, 50, 25, 60, 40, 40, 90], "仕事前の一杯は？", "しっかり目が覚めて、腹にたまるコクのあるやつだな", ["気合い入った。ありがとな", "もうちょいパンチがほしかったな"]),
  C("lily", "リリー", "🧚", "dreamy", "", "こんにちは。森からおさんぽしてきたの", [65, 15, 40, 30, 85, 55, 60], "好きな香りは？", "お花とフルーツ。うっとりする香りが好きなの", ["夢みたい。ありがとう", "香りがもうすこし、ほしかったな"]),
  C("shun", "シュン", "🧑‍🚀", "cool", "ペン", "こんにちは。宇宙みたいに広い気分です", [25, 45, 45, 45, 60, 30, 70], "好きな食べ物は？", "うーん、バランスの取れた、クセのないものが好きです", ["完璧でした。通信終了、ありがとう", "ふむ、バランスの調整が必要ですね"]),
  C("nana", "ナナ", "🐰", "kind", "", "こんにちは〜。ぽかぽかしたいな", [70, 15, 20, 45, 50, 70, 80], "好きな飲み物は？", "ホットミルクみたいな、あまくてぽかぽかするやつ", ["ぽかぽか！ しあわせ", "ちょっとさびしい味だったかも…"]),
  C("kai", "カイ", "🏄", "boy", "ケロ", "ちわー。海帰りでのど乾いたっす", [35, 30, 55, 25, 55, 15, 15], "海の帰りは？", "冷たくて酸っぱめのが最高なんすよ", ["うまっ！ また来るっす", "うーん、もっと冷たいのがよかったっす"]),
  C("mei", "メイ", "📚", "shy", "", "こんにちは。本を読みに来ました", [40, 30, 30, 55, 60, 45, 85], "読書のおともは？", "香りがよくて、ゆっくり飲めるものがいいですね", ["いい読書時間になりました", "もう少し、ゆったりした味だと嬉しいです"]),
  N(10, "tama", "タマ", "🐱", "tsun", "ニャ", "べ、別に来たくて来たんじゃないわ。たまたま通りかかっただけよ", [60, 30, 25, 40, 60, 50, 70], "好きな場所は？", "日なたの窓辺よ。あったかくて、ふわふわな気分になれるの", ["ま、まあまあね。また来てあげてもいいわ", "…次は、もっとがんばりなさいよ"]),
  N(11, "coco", "ココ", "🐰", "kind", "ぴょ", "こんにちは。おでかけ前に、寄ってみました", [55, 20, 35, 25, 70, 60, 55], "おでかけは、どこへ？", "ピクニックです。お花の香りのする、やさしい味がいいな", ["しあわせな気分になりました", "ちょっと、思っていたのとちがったかな"]),
  N(12, "moko", "モコ", "🐏", "shy", "めぇ", "あ、あの…あったかいのを、ください", [40, 25, 20, 60, 45, 55, 95], "寒がり？", "はい…ふわふわの毛でも、寒いんです。あつあつでまろやかなのが好き", ["あったまりました…ありがとう", "もう少し、あたたかいほうがよかった、です"]),
  N(13, "poni", "ポニ", "🐴", "genki", "ヒヒン", "よーし！ 朝の散歩がえりだよ！", [30, 45, 40, 30, 50, 15, 30], "朝は何してる？", "ぱかぱか走ってるよ！ 走ったあとは、冷たくてすっきりしたのが飲みたい！", ["元気いっぱい！ また走ってくる！", "もっとさっぱりしたのがよかった！"]),
  N(14, "hamu", "ハム", "🐹", "dreamy", "ちゅう", "ふわぁ…ほっぺに、おやつがいっぱいなの", [80, 10, 15, 35, 40, 75, 70], "ほっぺには何が？", "ひまわりのたね！ あまくて、ミルクたっぷりの飲みものにも合うのよ", ["しあわせ〜！ ほっぺがとろけちゃう", "もっとあまいほうがよかったなぁ"]),
  N(15, "mugi", "ムギ", "🐭", "cool", "チュ", "…仕込みの休憩だ。一杯もらおう", [20, 55, 30, 55, 65, 15, 80], "得意な料理は？", "パンとお菓子だな。豆の香りを楽しみたいから、ミルクは控えめでいい", ["いい仕事だ。参考になった", "もう一歩だな。精進しろ"]),
  N(16, "poko", "ポコ", "🦝", "aneki", "ポン", "よう、お邪魔するよ。夜の仕事前の、ひと息さ", [30, 50, 25, 65, 45, 35, 85], "夜は何してるの？", "屋台さ。夜ふかしでも目が覚める、コクのあるやつが助かるんだよ", ["気合いが入ったよ。また寄らせてもらうさ", "ちょいと、物足りなかったね"]),
  N(17, "wanta", "ワンタ", "🐶", "boy", "ワン", "おう！ 散歩のとちゅうで寄ったぜ", [45, 35, 30, 40, 60, 40, 60], "さんぽは好きか？", "大好きだぜ！ 帰ったら、ほっとするあったかいミルク入りがいいな", ["うまかった！ また散歩のついでに来るぜ", "うーん、ちょっと思ってたのと違ったな"]),
  N(18, "hiko", "アヒ子", "🦆", "ojou", "ガァ", "ごきげんよう。池のほとりから、おじゃましますわ", [65, 15, 40, 30, 70, 45, 65], "好きなお花は？", "さくらですわ。ほんのり甘くて、華やかな香りが好きですの", ["とても優雅なひとときでしたわ", "香りが、もう少し欲しかったですわ"]),
  N(19, "hari", "ハリー", "🦔", "elder", "ハリ", "ほっほ、トゲトゲしててすまんのう。ひと休みさせとくれ", [30, 60, 20, 70, 40, 30, 90], "自慢はなんじゃ？", "背中のトゲじゃよ。コクのある、しっかり濃いのが好きじゃ", ["うまかった。あったまったわい", "ちと軽すぎたかのう"]),
];

export type Mood = { id: string; label: string; hk: "sweet" | "bitter" | "temp" | "milk" | "aroma"; vague: Part; state: Part; want: Part; d: Partial<Taste> };
export const MOODS: Mood[] = [
  { id: "tired", label: "つかれている日", hk: "sweet", vague: ["今日はなんだか、へとへと", "is"], state: ["ずっと忙しくて、くたくた", "is"], want: ["ほっとする甘いもの", "want"], d: { sweet: 15, body: 10, bitter: -5 } },
  { id: "sleepy", label: "ねむい日", hk: "bitter", vague: ["ふあぁ…ねむい", "adj"], state: ["ぜんぜん眠れなくて、ねむい", "adj"], want: ["ガツンと目が覚めるもの", "want"], d: { bitter: 20, body: 10, aroma: 5, sweet: -10 } },
  { id: "reward", label: "ごほうびの日", hk: "sweet", vague: ["今日はちょっといいことがあった", "adj"], state: ["がんばった自分へのごほうびの日", "is"], want: ["とびきり甘いもの", "want"], d: { sweet: 25, milk: 15, body: 8 } },
  { id: "nervous", label: "きんちょうする日", hk: "aroma", vague: ["このあと、ちょっと緊張する予定がある", "adj"], state: ["このあと大事な予定があって、緊張ぎみ", "is"], want: ["いい香りで落ち着けるもの", "want"], d: { aroma: 15, acid: -5, bitter: -8 } },
  { id: "hot", label: "暑い日", hk: "temp", vague: ["外が、すごく暑かった", "adj"], state: ["暑くて暑くて、たまらなかった", "adj"], want: ["冷たいもの", "want"], d: { temp: -50 } },
  { id: "cold", label: "寒い日", hk: "temp", vague: ["今日はよく冷える", "adj"], state: ["寒くて凍えそうだった", "adj"], want: ["あつあつのもの", "want"], d: { temp: 25 } },
  { id: "happy", label: "うきうきの日", hk: "aroma", vague: ["なんだか今日は、うきうきしてる", "adj"], state: ["気分がよくて、うきうき", "is"], want: ["明るくて華やかな味", "want"], d: { aroma: 10, acid: 12, sweet: 5 } },
  { id: "sad", label: "しょんぼりの日", hk: "sweet", vague: ["ちょっとしょんぼりしてる", "adj"], state: ["ちょっと落ち込んでいる", "adj"], want: ["やさしくて甘い味", "want"], d: { sweet: 18, milk: 18, body: 6 } },
  { id: "focus", label: "集中したい日", hk: "bitter", vague: ["これから集中したい", "adj"], state: ["ここから集中したい", "adj"], want: ["すっきり苦めのもの", "want"], d: { bitter: 15, aroma: 10, sweet: -8 } },
  { id: "relax", label: "のんびりの日", hk: "milk", vague: ["今日はのんびりしたい気分", "is"], state: ["のんびりまったりしたい気分", "is"], want: ["まろやかでコクのあるもの", "want"], d: { milk: 12, body: 8 } },
];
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

// 答えのレパートリー（味の高さのだんかいごとに、3とおりずつ）
type Bank = Part[][];
const BANK: Record<"sweet" | "bitter" | "temp" | "milk" | "aroma", { limits: number[]; words: string[]; lines: Bank[] }> = {
  sweet: { limits: [25, 50, 75, 101], words: ["あまさ控えめ", "ほんのり甘く", "しっかり甘め", "とびきり甘く"], lines: [
    [[["甘くないの", "want"]], [["甘さ控えめのもの", "want"]], [["甘いの", "bad"]]],
    [[["ほんのり甘いくらい", "want"]], [["ちょっとだけ甘いの", "want"]], [["ほんのりした甘さ", "like"]]],
    [[["しっかり甘め", "want"]], [["甘いの", "like"]], [["コクのある甘さ", "like"]]],
    [[["とびきり甘いの", "want"]], [["あまーいもの", "like"]], [["めいっぱい甘いの", "want"]]],
  ] },
  bitter: { limits: [25, 50, 75, 101], words: ["にがみ苦手", "ほろ苦め", "しっかり苦め", "ガツンと苦め"], lines: [
    [[["にがいの", "bad"]], [["苦味はいらない", "adj"]], [["にがいのは、ちょっと", "adj"]]],
    [[["ほろ苦いくらい", "want"]], [["ちょっぴりほろ苦いの", "like"]], [["すこしだけ苦いの", "want"]]],
    [[["しっかり苦いの", "like"]], [["苦味がきいたもの", "want"]], [["苦いほうが落ち着く", "adj"]]],
    [[["ガツンと苦いの", "want"]], [["とことん苦いの", "like"]], [["苦いのが大好物", "is"]]],
  ] },
  temp: { limits: [25, 50, 75, 101], words: ["冷たいの", "ぬるめ", "あたたかく", "あつあつ"], lines: [
    [[["氷たっぷりの冷たいの", "want"]], [["キンキンに冷たいの", "want"]], [["冷たいの", "like"]]],
    [[["ひんやり、ぬるめ", "want"]], [["冷たすぎない、ぬるいくらい", "want"]], [["ぬるめのもの", "like"]]],
    [[["あたたかいの", "want"]], [["ほっとあったかいの", "want"]], [["ホットのほう", "like"]]],
    [[["あつあつの", "want"]], [["湯気がたつくらい熱いの", "want"]], [["とびきり熱いの", "like"]]],
  ] },
  milk: { limits: [15, 40, 65, 101], words: ["ミルクなし", "ミルク少し", "ミルクたっぷり", "ミルクしっかり"], lines: [
    [[["ミルクなしのブラック", "want"]], [["ミルクは入れない", "adj"]], [["ミルクなしのそのまま", "like"]]],
    [[["ミルクはほんの少し", "want"]], [["ちょっぴりだけミルクを入れたの", "want"]], [["ミルクは隠し味くらい", "is"]]],
    [[["ミルクたっぷり", "want"]], [["ミルクをたっぷり入れたの", "like"]], [["まろやかなミルク多め", "want"]]],
    [[["ミルクの味がしっかりするくらい", "want"]], [["ほとんどミルクみたいなの", "like"]], [["ミルクたっぷり、まろやか仕立て", "want"]]],
  ] },
  aroma: { limits: [40, 65, 101], words: ["香りは気にしない", "ほんのり香り", "華やかな香り"], lines: [
    [[["香りは気にしない", "adj"]], [["香りにこだわりはない", "adj"]], [["味がしっかりしていればいい", "adj"]]],
    [[["いい香りだとうれしい", "adj"]], [["ふんわり香るもの", "like"]], [["香りもほどほどに楽しめるもの", "want"]]],
    [[["華やかな香りのもの", "like"]], [["香りがふわっと立つもの", "want"]], [["香りが命", "is"]]],
  ] },
};
const bucket = (limits: number[], v: number) => limits.findIndex((l) => v < l);
export const voiceOf = (c: Customer): Voice => ({ persona: c.persona, tail: c.tail });
/** 接客ごと・質問ごとに、いつも同じ言いかたになる乱数 */
const rndFor = (seed: string) => seeded(seed);

/** 答えが「味のどのあたりか」を、画面のチェックリスト用に返す（その日の希望そのものは出さず、だんかいだけ） */
export type Hint = { key: TasteKey; lo: number; hi: number; word: string };
export function hintOf(c: Customer, m: Mood, qid: string): Hint | null {
  const t = targetOf(c, m);
  const keyOf = (k: keyof typeof BANK, tk: TasteKey): Hint => {
    const b = BANK[k], i = bucket(b.limits, t[tk]);
    return { key: tk, lo: i === 0 ? 0 : b.limits[i - 1], hi: i === b.limits.length - 1 ? 100 : b.limits[i] - 1, word: b.words[i] };
  };
  switch (qid) {
    case "sweet": return keyOf("sweet", "sweet");
    case "bitter": return keyOf("bitter", "bitter");
    case "temp": return keyOf("temp", "temp");
    case "milk": return keyOf("milk", "milk");
    case "aroma": return keyOf("aroma", "aroma");
    case "mood": return keyOf(m.hk, m.hk);
    default: return null;
  }
}
/** 質問への答え（性格と口癖つき）。seed は、接客のID */
export function answerOf(c: Customer, m: Mood, qid: string, seed: string): string | null {
  const v = voiceOf(c), rnd = rndFor(`${seed}:${qid}`), t = targetOf(c, m);
  const lead = leadOf(v, rnd);
  const pick = (k: keyof typeof BANK, tk: TasteKey) => { const b = BANK[k]; const opts = b.lines[bucket(b.limits, t[tk])]; return opts[rnd(opts.length)]; };
  switch (qid) {
    case "mood": return lead + sayAll(v, [m.state, m.want], rnd);
    case "sweet": return lead + sayAll(v, pick("sweet", "sweet"), rnd);
    case "bitter": return lead + sayAll(v, pick("bitter", "bitter"), rnd);
    case "temp": return lead + sayAll(v, pick("temp", "temp"), rnd);
    case "milk": return lead + sayAll(v, pick("milk", "milk"), rnd);
    case "aroma": return lead + sayAll(v, pick("aroma", "aroma"), rnd);
    case "personal": return lead + withTail(c.a, c.tail);
    default: return null;
  }
}
/** お客さんが入ってきたときの、あいさつ＋ひとこと */
export function introOf(c: Customer, m: Mood, seed: string): string[] {
  const v = voiceOf(c), rnd = rndFor(`${seed}:intro`);
  return [withTail(c.hello, c.tail), leadOf(v, rnd) + sayAll(v, [m.vague], rnd)];
}

// ---- 採点 ----
const W: Record<TasteKey, number> = { sweet: 1, bitter: 1, acid: 1, body: 1, aroma: 0.8, milk: 1, temp: 1.2 };
const PRECIOUS = ["bluemountain", "geisha"];
export type Evaluation = {
  taste: Taste; target: Taste; diffs: Taste;
  scores: { match: number; balance: number; operation: number; art: number; completeness: number };
  satisfaction: number; grade: Grade; exp: number; clashes: string[];
  good: string[]; improve: string[]; comment: string[]; bye: string;
};
export function evaluate(c: Customer, m: Mood, d: Drink, ops: Ops, catalog: Catalog, seed: string): Evaluation {
  const taste = computeTaste(d, catalog), target = targetOf(c, m);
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
  const parts = [Math.min(100, Math.max(0, ops.grind)), typeof ops.pour === "number" ? Math.min(100, Math.max(0, ops.pour)) : gaugePrecision(d.extractPos)];   // ミルクは量を選ぶだけなので、操作の点には入れない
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
  const bean = findItem("bean", d.bean, catalog)!, ext = findItem("ext", d.ext, catalog)!, milk = findItem("milk", d.milk, catalog)!;
  const v = voiceOf(c), rnd = rndFor(`${seed}:comment`);
  const S = (...parts: Part[]) => sayAll(v, parts, rnd);
  const comment = [headOf(v, grade, rnd)];
  comment.push(S([`${bean.name}を${ext.name}で淹れた味`, "is"], [taste.aroma >= 55 ? "香りがふわっと広がる" : taste.body >= 55 ? "しっかりした味わい" : "すっきりした味わい", "adj"]));
  if (d.milk !== "none") comment.push(S([`${milk.name}の口当たり`, "is"], [taste.milk >= 55 ? "やさしくて、ミルクの存在感がある" : "ほんのり感じられる", "adj"]));
  const worst = [...TASTE_KEYS].sort((a, b) => Math.abs(diffs[b]) - Math.abs(diffs[a]))[0];
  const SAY: Record<TasteKey, [string, string]> = {
    sweet: ["もう少し甘いと、うれしかった", "ちょっと甘さが強めだった"], bitter: ["苦味は、少し物足りなかった", "苦味が強めだった"],
    acid: ["もう少し酸味がほしかった", "酸味が、ちょっと強めだった"], body: ["もう少しコクがあると嬉しかった", "ちょっと重たい感じがした"],
    aroma: ["香りが、もう少しほしかった", "香りが強すぎたかも"], milk: ["ミルクの感じが、もう少しほしかった", "ミルクが多めだった"],
    temp: [d.temp < 50 && !(d.base === "cold") ? "もう少し、あたたかいほうが好みだった" : "もう少しあたたかいと、うれしかった", "もう少し冷たいほうが好みだった"],
  };
  comment.push(Math.abs(diffs[worst]) < 14 ? S(["味のバランスが、私の気分にぴったりだった", "adj"]) : S([SAY[worst][diffs[worst] < 0 ? 0 : 1], "adj"]));
  if (artKind !== "none") comment.push(art >= 80 ? S(["ラテアートも素敵で、飲むのがもったいないくらい", "adj"]) : art >= 50 ? S(["ラテアート、かわいい", "adj"]) : S(["ラテアートは少しくずれたけど、愛嬌がある", "adj"]));
  return { taste, target, diffs, scores: { match, balance, operation, art, completeness }, satisfaction, grade, exp, clashes, good, improve, comment, bye: withTail(c.bye[grade === "S" || grade === "A" || grade === "B" ? 0 : 1], c.tail) };
}
