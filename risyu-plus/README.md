# Risyu+

二人だけで使うプライベートアプリ。実装は段階ごとに進めています（現在：段階0 土台）。

## 必要なもの

- Node.js 22 以上（LTS）
- 開発・テスト用の PostgreSQL 15 以上（本番の Supabase とは別に、手元で使います）

## よく使うコマンド

以下のコマンドは `risyu-plus/` ディレクトリで実行してください。リポジトリのルートから始める場合は、先に `cd risyu-plus` を実行します。

| コマンド | 内容 |
| --- | --- |
| `npm install` | 必要なものをインストール |
| `npm run dev` | 開発用に起動（http://localhost:3000） |
| `npm run check` | 型チェック・静的チェック・テスト・ビルドをまとめて実行 |
| `npm run db:migrate` | `.env.local` の `DATABASE_URL` にマイグレーションを適用 |

## 秘密の値

`.env.example` を `.env.local` にコピーして値を入れます。`.env.local` は Git に入りません。
本番の値は Vercel の環境変数に設定します。チャットやコードに貼らないでください。

## DB のテスト

`TEST_DATABASE_URL`（手元の PostgreSQL。未設定なら `postgres://postgres@127.0.0.1:54329/postgres`）に、
テストごとに使い捨てのデータベースを作って実行します。本番のDBには接続しません。

## DB の変更

`supabase/migrations/` に、`YYYYMMDDHHMMSS_名前.sql` の形式で追加します。
適用済みのファイルは編集しません。
