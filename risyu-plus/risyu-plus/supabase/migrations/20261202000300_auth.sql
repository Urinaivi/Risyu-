-- 認証とアカウント：users / setup_status / invites / recovery_credentials / sessions / login_attempts

-- ユーザー（最大2名：管理者1名と彼氏1名）
create table public.users (
  id            uuid primary key default gen_random_uuid(),
  nickname      text not null check (char_length(nickname) between 1 and 20),
  nickname_key  text not null check (nickname_key = lower(nickname_key) and char_length(nickname_key) between 1 and 40),
  role          text not null check (role in ('admin', 'member')),
  password_hash text not null check (password_hash like '$argon2id$%'),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  -- 役割ごとに1名だけ。これで3人目はDBが必ず拒否する。
  constraint users_role_unique unique (role),
  constraint users_id_role_unique unique (id, role),
  constraint users_nickname_key_unique unique (nickname_key)
);

-- 初回セットアップの完了記録（常に1行だけ）
create table public.setup_status (
  id           boolean primary key default true check (id),
  completed_at timestamptz not null default now()
);

-- 招待コード（コードそのものは保存せず、ハッシュだけを保存する）
create table public.invites (
  id         uuid primary key default gen_random_uuid(),
  code_hash  text not null unique,
  created_by uuid not null references public.users (id),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at    timestamptz,
  used_by    uuid references public.users (id),
  revoked_at timestamptz,
  check (expires_at > created_at),
  check ((used_at is null) = (used_by is null))
);
-- 有効な（未使用で取り消されていない）招待は、同時に1件だけ。
create unique index invites_one_active
  on public.invites ((true)) where used_at is null and revoked_at is null;

-- 復旧キー（管理者の1件だけ。キーそのものは保存しない）
create table public.recovery_credentials (
  id         boolean primary key default true check (id),
  user_id    uuid not null,
  role       text not null default 'admin' check (role = 'admin'),
  key_hash   text not null check (key_hash like '$argon2id$%'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (user_id, role) references public.users (id, role) on delete cascade
);

-- ログインの状態（トークンはハッシュだけを保存する）
create table public.sessions (
  id           uuid primary key default gen_random_uuid(),
  token_hash   text not null unique,
  user_id      uuid not null references public.users (id) on delete cascade,
  created_at   timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  expires_at   timestamptz not null,
  check (expires_at > created_at)
);
create index sessions_user_id_idx on public.sessions (user_id);

-- 試行回数の制限（接続元やニックネームは、そのままでは保存せず、鍵付きハッシュにする）
create table public.login_attempts (
  bucket_hash       text primary key,
  failed_count      integer not null default 0 check (failed_count >= 0),
  window_started_at timestamptz not null default now(),
  locked_until      timestamptz,
  updated_at        timestamptz not null default now()
);

create trigger users_set_updated_at
  before update on public.users
  for each row execute function public.set_updated_at();
create trigger recovery_credentials_set_updated_at
  before update on public.recovery_credentials
  for each row execute function public.set_updated_at();

-- RLS：すべて有効にし、ポリシーは作らない。ブラウザ向けの役割からは何も読み書きできない。
alter table public.users                enable row level security;
alter table public.setup_status         enable row level security;
alter table public.invites              enable row level security;
alter table public.recovery_credentials enable row level security;
alter table public.sessions             enable row level security;
alter table public.login_attempts       enable row level security;
