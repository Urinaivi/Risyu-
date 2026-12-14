import { query } from "../db";
import type { AuthUser } from "../auth/session";
import { getSummary, listDebts } from "../money/service";
import { letterCounts } from "../letters/service";
import { getInbox } from "../points/tickets";
import { averagePeriodDays, predictCycle } from "../../lib/cycle-calc";
import { jstToday } from "../../lib/date";

type MemoRow = { id: string; d: string; body: string; nick: string };
type WishRow = { id: string; name: string; rating: number; category: string | null };

/** ホーム画面用のまとめ。価格の合計は出さない（設計書） */
export async function getHome(user: AuthUser) {
  const today = jstToday();
  const recentSql = `select m.id, to_char(m.memo_date,'YYYY-MM-DD') as d, m.body, u.nickname as nick
       from public.calendar_memos m join public.users u on u.id = m.created_by
      where m.memo_date < $1::date order by m.memo_date desc, m.created_at desc limit 3`;
  const wishSql = (own: boolean) =>
    `select id, name, rating, category from public.wish_items
      where owner_id ${own ? "=" : "<>"} $1 and not purchased and rating >= 4
      order by rating desc, created_at desc limit 3`;
  const wishCountSql = (own: boolean) =>
    `select count(*)::int as c from public.wish_items where owner_id ${own ? "=" : "<>"} $1 and not purchased`;

  const [summary, open, recent, periods, mineTop, theirTop, mineCount, theirCount, letters, pointsInbox] = await Promise.all([
    getSummary(user.id),
    listDebts("open"),
    query<MemoRow>(recentSql, [today]),
    query<{ s: string; e: string | null }>(
      `select to_char(start_date,'YYYY-MM-DD') as s, to_char(end_date,'YYYY-MM-DD') as e from public.period_records order by start_date`,
    ),
    query<WishRow>(wishSql(true), [user.id]),
    query<WishRow>(wishSql(false), [user.id]),
    query<{ c: number }>(wishCountSql(true), [user.id]),
    query<{ c: number }>(wishCountSql(false), [user.id]),
    letterCounts(user),
    getInbox(user),
  ]);

  const cycle = predictCycle(periods.map((p) => p.s), today);
  const openPeriod = periods.find((p) => p.e === null) ?? null;
  const memo = (r: MemoRow) => ({ id: r.id, date: r.d, body: r.body, createdByName: r.nick });
  const wish = (r: WishRow) => ({ id: r.id, name: r.name, rating: r.rating, category: r.category });

  return {
    today,
    me: { id: user.id, nickname: user.nickname, role: user.role },
    money: {
      owedToMe: summary.owedToMe, iOwe: summary.iOwe, net: summary.net,
      partnerExists: summary.partnerExists, partnerName: summary.partnerName,
      openCount: open.debts.length + (open.truncated ? 1 : 0),
      items: open.debts.slice(0, 3).map((d) => ({
        id: d.id, title: d.title, remaining: d.remaining, debtorName: d.debtorName, paidByName: d.paidByName, occurredOn: d.occurredOn,
      })),
    },
    recentMemos: recent.map(memo),
    cycle: {
      status: cycle.status, nextStart: cycle.nextStart, nextRange: cycle.nextRange, overdueDays: cycle.overdueDays,
      ovulation: cycle.ovulation, fertile: cycle.fertile, uncertain: cycle.uncertain, uncertainReasons: cycle.uncertainReasons,
      averagePeriod: averagePeriodDays(periods.map((p) => ({ start: p.s, end: p.e }))),
      inProgressSince: openPeriod?.s ?? null,
    },
    canEditCycle: user.role === "admin",
    wishes: {
      mine: { openCount: mineCount[0].c, top: mineTop.map(wish) },
      partner: { openCount: theirCount[0].c, top: theirTop.map(wish) },
    },
    letters: { role: user.role, unread: letters.unread, unseenResolutions: letters.unseenResolutions },
    points: { requests: pointsInbox.requests.length, notices: pointsInbox.notices.filter((n) => n.kind === "approved").length },
  };
}
