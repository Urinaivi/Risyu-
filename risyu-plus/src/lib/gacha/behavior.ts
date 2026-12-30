// アバターの行動のきまり（純関数）。画面の部品から切り離してあるので、テストできる。
// 連続ログイン日数によって増える動きは、ここだけで決める。画面には、段階の名前・進み具合・条件を一切出さない。

/** 動きが増える連続ログイン日数（管理者が決める）。段階1〜4・6〜8（段階5は、新しい動きが無いので、4と同じ） */
export type MotionDays = { sway: number; gesture: number; peek: number; walk: number; twirl: number; dance: number; sparkle: number };
export const MOTION_STEPS: { key: keyof MotionDays; tier: number; label: string }[] = [
  { key: "sway", tier: 1, label: "ゆれる" },
  { key: "gesture", tier: 2, label: "からだをゆらすしぐさ・のびをする（腕は動きません）" },
  { key: "peek", tier: 3, label: "ほかの画面からのぞく・すわる" },
  { key: "walk", tier: 4, label: "画面の中を自由に歩く" },
  { key: "twirl", tier: 6, label: "くるっと回る" },
  { key: "dance", tier: 7, label: "おどる" },
  { key: "sparkle", tier: 8, label: "きらきらする" },
];
export const DEFAULT_MOTION_DAYS: MotionDays = { sway: 1, gesture: 8, peek: 21, walk: 41, twirl: 80, dance: 100, sparkle: 365 };
/** 日数は、段階が上がるほど大きくなければならない */
export const motionDaysValid = (d: MotionDays): boolean => {
  const v = MOTION_STEPS.map((m) => d[m.key]);
  return v.every((n) => Number.isInteger(n) && n >= 1 && n <= 10000) && v.every((n, i) => i === 0 || n > v[i - 1]);
};

/** 連続ログイン日数 → 動きの段階（0〜8）。数字は内部だけで使う */
export function motionTier(streak: number, days: MotionDays = DEFAULT_MOTION_DAYS): number {
  let tier = 0;
  for (const m of MOTION_STEPS) if (streak >= days[m.key]) tier = m.tier;
  return streak <= 0 ? 0 : tier;
}

export type Action =
  | "sway" | "gesture" | "wave" | "look" | "stretch" | "sit" | "sleep" | "peek" | "walk"
  | "coins" | "calendar" | "browse" | "relax" | "twirl" | "dance" | "sparkle";
export type Screen = "home" | "money" | "calendar" | "wishes" | "points" | "gacha" | "other";

export function screenOf(pathname: string): Screen {
  const seg = pathname.split("/")[1] ?? "";
  return (({ home: "home", money: "money", calendar: "calendar", wishes: "wishes", points: "points", gacha: "gacha" }) as Record<string, Screen>)[seg] ?? "other";
}

/** 睡眠は夜（22:00〜翌7:00）だけ。日本時間の「時」で判定 */
export const isNight = (hourJst: number): boolean => hourJst >= 22 || hourJst < 7;

/** 画面ごとの専用行動（共通の行動に加えて起こる） */
export const SCREEN_ACTIONS: Record<Screen, Action[]> = {
  home: ["relax", "wave"], money: ["coins"], calendar: ["calendar"], wishes: ["browse"], points: ["sparkle"], gacha: ["sparkle"], other: [],
};

/** 今できる行動と、起こりやすさ。段階が低いうちは、できることが少ない */
export function allowedActions(tier: number, screen: Screen, hourJst: number): { action: Action; weight: number }[] {
  if (tier <= 0) return [];
  const out: { action: Action; weight: number }[] = [];
  const add = (action: Action, weight: number) => out.push({ action, weight });
  add("sway", 3);
  if (tier >= 2) { add("gesture", 3); add("wave", 2); add("look", 2); add("stretch", 1); for (const a of SCREEN_ACTIONS[screen]) add(a, 3); }
  if (tier >= 3) { add("sit", 2); add("peek", 2); }
  if (tier >= 4) add("walk", 4);
  if (tier >= 6) add("twirl", 1);     // 80日〜
  if (tier >= 7) add("dance", 1);     // 100日〜
  if (tier >= 8) add("sparkle", 1);   // 365日〜
  if (isNight(hourJst) && tier >= 2) add("sleep", 5);   // 夜だけ、その場で丸くなって寝る
  return out;
}

/** 次の行動までの間：30秒〜3分のあいだのランダム */
export const nextDelayMs = (rng: () => number): number => 30_000 + Math.floor(rng() * 150_000);

export function pickAction(tier: number, screen: Screen, hourJst: number, rng: () => number): Action | null {
  const list = allowedActions(tier, screen, hourJst);
  const total = list.reduce((s, a) => s + a.weight, 0);
  if (total === 0) return null;
  let x = rng() * total;
  for (const a of list) { x -= a.weight; if (x < 0) return a.action; }
  return list[list.length - 1].action;
}

/** 自由に動けるのは、この段階から。それまでのアバターは、文字やボタンに重ならない場所にだけいる */
export const FREE_ROAM_TIER = 4;
export const canRoam = (tier: number): boolean => tier >= FREE_ROAM_TIER;
/** 他の画面から顔をのぞかせられるのは、この段階から */
export const canPeek = (tier: number): boolean => tier >= 3;

/** 撫でる操作：横にスワイプして、向きが変わるたびに1回ずつ数える（行き1回、戻り1回） */
export class StrokeCounter {
  private lastX: number | null = null;
  private dir = 0;
  private run = 0;
  constructor(private threshold = 24) {}
  reset(): void { this.lastX = null; this.dir = 0; this.run = 0; }
  /** 指（ポインタ）の横位置を渡す。数え増えた回数を返す（0か1） */
  move(x: number): number {
    if (this.lastX === null) { this.lastX = x; return 0; }
    const dx = x - this.lastX;
    this.lastX = x;
    if (dx === 0) return 0;
    const d = dx > 0 ? 1 : -1;
    if (this.dir !== 0 && d !== this.dir) { this.dir = d; this.run = Math.abs(dx); return 0; }   // 向きが変わったら、そこから測り直す
    this.dir = d;
    this.run += Math.abs(dx);
    if (this.run >= this.threshold) { this.run = 0; return 1; }
    return 0;
  }
}

/** ふれたときのエフェクト（文字や吹き出しは使わない） */
export const STROKE_EFFECTS = ["💗", "✨", "⭐", "🌸", "💖", "🫧"] as const;
export const pickEffect = (rng: () => number): (typeof STROKE_EFFECTS)[number] => STROKE_EFFECTS[Math.floor(rng() * STROKE_EFFECTS.length)];
