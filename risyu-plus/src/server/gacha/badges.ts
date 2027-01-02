import { query } from "../db";

/** 赤丸（バッジ）の数え方。「見た日時」は端末のCookieに残してあり、APIにはクエリで渡される（大事なデータではない） */
export const SEEN_KEYS = ["draw", "dress", "dex", "album"] as const;
export type SeenKey = (typeof SEEN_KEYS)[number];
export type Badges = { exchange: number; draw: number; dress: number; dex: number; album: number; minigame: number; total: number };

/** "draw:2027-01-02T00:00:00.000Z,dex:..." を読む。形が正しくないものは、無いものとして扱う */
export function parseSeen(raw: string | null): Partial<Record<SeenKey, Date>> {
  const out: Partial<Record<SeenKey, Date>> = {};
  for (const part of (raw ?? "").slice(0, 400).split(",")) {
    const i = part.indexOf(":");
    if (i < 0) continue;
    const k = part.slice(0, i) as SeenKey;
    if (!SEEN_KEYS.includes(k)) continue;
    const d = new Date(part.slice(i + 1));
    if (!Number.isNaN(d.getTime())) out[k] = d;
  }
  return out;
}

export async function getBadges(userId: string, seen: Partial<Record<SeenKey, Date>>, now = new Date()): Promise<Badges> {
  // 見た日時が無いもの（はじめて）は、赤丸を出さない（端末側で、いまの日時を入れてもらう）
  const since = (k: SeenKey) => seen[k] ?? now;
  const one = async (sql: string, params: unknown[]) => (await query<{ n: number }>(sql, params))[0].n;
  const [exchange, draw, dress, dex, album, minigame] = await Promise.all([
    one(`select count(*)::int as n from public.gacha_exchanges where to_user=$1 and status='pending'`, [userId]),
    one(`select count(*)::int as n from public.gacha_themes where published and starts_at > $1 and starts_at <= $2 and (ends_at is null or ends_at > $2)`, [since("draw"), now]),
    one(`select count(*)::int as n from public.gacha_items where user_id=$1 and acquired_at > $2`, [userId, since("dress")]),
    one(`select count(*)::int as n from public.gacha_items where user_id=$1 and acquired_at > $2`, [userId, since("dex")]),
    one(`select count(*)::int as n from public.gacha_albums where user_id=$1 and created_at > $2`, [userId, since("album")]),
    // 相手が、ふたり麻雀で待っている
    one(`select count(*)::int as n from public.mahjong_games where status='waiting' and host_id <> $1 and created_at > $2::timestamptz - interval '2 hours'`, [userId, now]),
  ]);
  return { exchange, draw, dress, dex, album, minigame, total: exchange + draw + dress + dex + album + minigame };
}
