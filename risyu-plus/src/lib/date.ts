// 日付は、日本時間の暦日を "YYYY-MM-DD" の文字列で扱う（時刻やタイムゾーンのずれを避けるため）。

export function jstToday(now: Date = new Date()): string {
  return now.toLocaleDateString("sv-SE", { timeZone: "Asia/Tokyo" });
}

const RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isValidDate(s: string): boolean {
  const m = RE.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.toISOString().slice(0, 10) === s;
}

/** 1970-01-01 からの日数 */
export function dayNumber(s: string): number {
  const m = RE.exec(s);
  if (!m) throw new Error("invalid date");
  return Math.round(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86_400_000);
}

export function fromDayNumber(n: number): string {
  return new Date(n * 86_400_000).toISOString().slice(0, 10);
}

export function addDays(s: string, n: number): string {
  return fromDayNumber(dayNumber(s) + n);
}

/** b − a（日数） */
export function diffDays(a: string, b: string): number {
  return dayNumber(b) - dayNumber(a);
}

/** 0=日曜 … 6=土曜 */
export function weekday(s: string): number {
  return new Date(dayNumber(s) * 86_400_000).getUTCDay();
}

export function isValidMonth(s: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(s) && s >= "2000-01" && s <= "2100-12";
}

export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number);
  const idx = y * 12 + (m - 1) + delta;
  return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, "0")}`;
}

/** 月カレンダー（日曜始まり・6週間分）の最初の日 */
export function gridStart(month: string): string {
  const first = `${month}-01`;
  return addDays(first, -weekday(first));
}
