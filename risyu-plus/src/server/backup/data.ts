import { BackupError } from "./crypto";

// バックアップに入れるデータの集め方と、戻し方。
// どのテーブルも、DBの中身を JSON にして取り出し、戻すときも JSON から型を合わせて入れる。
// 戻すときもDBの制約（外部キー・チェック・履歴を壊さない仕組み）はそのまま働くので、壊れたデータは入らない。
export type Mode = "export" | "full";
export type Q = (text: string, params?: unknown[]) => Promise<Record<string, unknown>[]>;

type TableDef = { name: string; modes: Mode[] };
const BOTH: Mode[] = ["export", "full"];
const FULL: Mode[] = ["full"];

// 順番は、外部キーの親が先（戻すときにこの順で入れる）
export const TABLES: TableDef[] = [
  { name: "users", modes: BOTH },
  { name: "setup_status", modes: BOTH },
  { name: "invites", modes: FULL },
  { name: "recovery_credentials", modes: FULL },
  { name: "money_state", modes: BOTH },
  { name: "debts", modes: BOTH },
  { name: "payments", modes: BOTH },
  { name: "gas_calculation_settings", modes: BOTH },
  { name: "gas_routes", modes: BOTH },
  { name: "offset_transactions", modes: BOTH },
  { name: "offset_allocations", modes: BOTH },
  { name: "offset_reversals", modes: BOTH },
  { name: "offset_reversal_lines", modes: BOTH },
  { name: "calendar_memos", modes: BOTH },
  { name: "period_records", modes: BOTH },
  { name: "period_spotting_records", modes: BOTH },
  { name: "period_day_details", modes: BOTH },
  { name: "wish_images", modes: FULL },
  { name: "wish_items", modes: BOTH },
  { name: "user_settings", modes: BOTH },
  { name: "letters", modes: BOTH },
  { name: "letter_edits", modes: BOTH },
  { name: "points_meta", modes: BOTH },
  { name: "points_catalog", modes: BOTH },
  { name: "points_proposals", modes: BOTH },
  { name: "points_weekly_goals", modes: BOTH },
  { name: "points_daily_clears", modes: BOTH },
  { name: "points_week_clears", modes: BOTH },
  { name: "points_tickets", modes: BOTH },
  { name: "points_ticket_requests", modes: BOTH },
  { name: "points_notices", modes: BOTH },
  { name: "points_ledger", modes: BOTH },
  { name: "gacha_wallets", modes: BOTH },
  { name: "gacha_ledger", modes: BOTH },
  { name: "gacha_images", modes: FULL },
  { name: "gacha_themes", modes: BOTH },
  { name: "gacha_parts", modes: BOTH },
  { name: "gacha_rates", modes: BOTH },
  { name: "gacha_settings", modes: BOTH },
  { name: "gacha_draw_history", modes: BOTH },
  { name: "gacha_items", modes: BOTH },
  { name: "gacha_login", modes: BOTH },
  { name: "gacha_minigame_plays", modes: BOTH },
  { name: "barista_plays", modes: BOTH },
  { name: "mahjong_games", modes: BOTH },
  { name: "gacha_quest_defs", modes: BOTH },
  { name: "gacha_quest_days", modes: BOTH },
  { name: "gacha_quest_claims", modes: BOTH },
  { name: "gacha_avatars", modes: BOTH },
  { name: "gacha_dress_drafts", modes: BOTH },
  { name: "gacha_expressions", modes: BOTH },
  { name: "gacha_stroke_days", modes: BOTH },
  { name: "gacha_outfits", modes: BOTH },
  { name: "gacha_albums", modes: FULL },
  { name: "gacha_exchanges", modes: BOTH },
  { name: "gacha_exchange_items", modes: BOTH },
  { name: "gacha_sales", modes: BOTH },
  { name: "gacha_secret_notices", modes: BOTH },
  { name: "gacha_events", modes: BOTH },
  { name: "gacha_rescue", modes: BOTH },
];

// 一時的な情報なので、どのバックアップにも入れない（ログイン状態・試行回数・二重送信防止の記録）
export const EXCLUDED_TABLES = ["sessions", "login_attempts", "idempotency_keys", "gacha_draw_requests", "push_config", "push_subscriptions"];

// アプリ内の書き出しでは、パスワードのハッシュも入れない。戻したあとは、PCのスクリプトで新しいパスワードを決める
export const LOCKED_PASSWORD_HASH = "$argon2id$locked-until-password-is-reset";

export type BackupData = {
  app: "Risyu+";
  kind: "risyu-backup-data";
  version: 1;
  mode: Mode;
  createdAt: string;
  schemaVersion: string;
  counts: Record<string, number>;
  tables: Record<string, Record<string, unknown>[]>;
};

export async function currentSchemaVersion(q: Q): Promise<string> {
  const rows = await q(`select max(version) as v from app_internal.migrations`);
  return String(rows[0]?.v ?? "");
}

export async function collectData(q: Q, mode: Mode, now: Date = new Date()): Promise<BackupData> {
  const tables: BackupData["tables"] = {};
  const counts: Record<string, number> = {};
  for (const t of TABLES) {
    if (!t.modes.includes(mode)) continue;
    // t.name は、上の固定の一覧にあるものだけ
    const rows = (await q(`select row_to_json(t) as r from public.${t.name} t`)).map(
      (x) => x.r as Record<string, unknown>,
    );
    if (mode === "export" && t.name === "users") for (const r of rows) delete r.password_hash;
    tables[t.name] = rows;
    counts[t.name] = rows.length;
  }
  return {
    app: "Risyu+",
    kind: "risyu-backup-data",
    version: 1,
    mode,
    createdAt: now.toISOString(),
    schemaVersion: await currentSchemaVersion(q),
    counts,
    tables,
  };
}

export function assertBackupData(x: unknown): asserts x is BackupData {
  const d = x as Partial<BackupData> | null;
  const ok =
    d && d.app === "Risyu+" && d.kind === "risyu-backup-data" && d.version === 1 &&
    (d.mode === "export" || d.mode === "full") && typeof d.createdAt === "string" &&
    typeof d.schemaVersion === "string" && d.tables && typeof d.tables === "object";
  if (!ok) throw new BackupError("バックアップの中身の形式が正しくありません");
  for (const t of TABLES) {
    if (!t.modes.includes(d.mode as Mode)) continue;
    if (!Array.isArray(d.tables![t.name])) throw new BackupError(`バックアップに「${t.name}」が含まれていません`);
  }
}

/** 戻す前に、戻し先の状態を確認する。問題があれば、日本語のメッセージで止める */
export async function assertRestorable(q: Q, data: BackupData): Promise<void> {
  const current = await currentSchemaVersion(q);
  if (current !== data.schemaVersion) {
    throw new BackupError(
      `DBの版（${current || "なし"}）がバックアップの版（${data.schemaVersion}）と違います。` +
        "先に同じ版までマイグレーション（npm run db:migrate）を実行してください。",
    );
  }
  for (const t of TABLES) {
    if (t.name === "money_state") continue; // マイグレーションで最初から1行ある
    const rows = await q(`select count(*)::int as n from public.${t.name}`);
    if (Number(rows[0].n) > 0) {
      throw new BackupError(
        "復元先のDBにすでにデータがあります。復元は、空のDB（マイグレーションだけ実行した新しいDB）にだけできます。",
      );
    }
  }
}

/** 呼び出し側が begin / commit で囲むこと。途中で失敗したら、全部取り消される */
export async function restoreData(q: Q, data: BackupData): Promise<Record<string, number>> {
  assertBackupData(data);
  await assertRestorable(q, data);
  const restored: Record<string, number> = {};
  for (const t of TABLES) {
    const rows = data.tables[t.name];
    if (!rows) continue;
    if (t.name === "money_state") await q(`delete from public.money_state`);
    const list =
      t.name === "users" && data.mode === "export"
        ? rows.map((r) => ({ ...r, password_hash: LOCKED_PASSWORD_HASH }))
        : rows;
    if (list.length > 0) {
      await q(`insert into public.${t.name} select * from json_populate_recordset(null::public.${t.name}, $1::json)`, [
        JSON.stringify(list),
      ]);
    }
    if (t.name === "points_ledger" && list.length > 0) {
      // 並び順の番号が、戻したデータの続きから振られるようにする
      await q(`select setval(pg_get_serial_sequence('public.points_ledger', 'seq'), (select max(seq) from public.points_ledger))`);
    }
    const serial = ({ gacha_ledger: "seq", gacha_draw_history: "id" } as Record<string, string>)[t.name];
    if (serial && list.length > 0) {
      await q(`select setval(pg_get_serial_sequence('public.${t.name}', '${serial}'), (select max(${serial}) from public.${t.name}))`);
    }
    const n = Number((await q(`select count(*)::int as n from public.${t.name}`))[0].n);
    if (n !== list.length) throw new BackupError(`「${t.name}」の件数が一致しませんでした。復元を取り消します`);
    restored[t.name] = n;
  }
  return restored;
}
