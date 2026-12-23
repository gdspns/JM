-- JM 分表存储结构（Supabase / PostgreSQL）
-- 在 Supabase 控制台 SQL Editor 或通过 Management API 执行一次即可（可重复执行）。
-- 所有表开启 RLS 且不建任何策略：anon / 公开密钥无法读写，只有服务端 secret key（service_role）可访问。
-- 旧的 public.jm_state 仅用于一次性迁移历史数据，新数据全部写入下列独立表。

-- ---------- 管理员表 ----------
create table if not exists public.jm_admins (
  id text primary key,
  email text not null unique,
  password_hash text not null,
  password_salt text not null,
  role text not null default 'admin',
  status text not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_login_at timestamptz
);

-- ---------- 管理员会话 ----------
create table if not exists public.jm_admin_sessions (
  id text primary key,
  email text not null,
  data jsonb not null,
  expires_at bigint not null
);

-- ---------- 用户（含余额、密码哈希、状态） ----------
create table if not exists public.jm_users (
  id text primary key,
  data jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists jm_users_email_uidx on public.jm_users ((data->>'email'));

-- ---------- 用户会话 ----------
create table if not exists public.jm_sessions (
  id text primary key,
  user_id text not null,
  data jsonb not null,
  expires_at bigint not null
);
create index if not exists jm_sessions_user_idx on public.jm_sessions (user_id);

-- ---------- 号码归属 / 短信记录 ----------
create table if not exists public.jm_numbers (
  id text primary key,
  data jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists jm_numbers_phone_idx on public.jm_numbers ((data->>'phone'));

create table if not exists public.jm_messages (
  id text primary key,
  data jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists jm_messages_owner_idx on public.jm_messages ((data->>'ownerId'));

-- ---------- 充值订单 / 资金流水 ----------
create table if not exists public.jm_orders (
  id text primary key,
  data jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists jm_orders_user_idx on public.jm_orders ((data->>'userId'));

create table if not exists public.jm_ledger (
  id text primary key,
  data jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists jm_ledger_user_idx on public.jm_ledger ((data->>'userId'));

-- ---------- 邮箱验证码 / 实名 / 审计 ----------
create table if not exists public.jm_codelog (
  id text primary key,
  data jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.jm_kyc (
  id text primary key,
  data jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.jm_audit (
  id text primary key,
  data jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------- 访客记录（IP、地区、停留、页面、来源应用、设备） ----------
create table if not exists public.jm_visitors (
  id text primary key,
  data jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists jm_visitors_created_at_idx on public.jm_visitors (created_at desc);

-- ---------- PingMe 平台原价缓存（每周自动同步） ----------
create table if not exists public.jm_app_prices (
  id text primary key,
  data jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists jm_app_prices_app_idx on public.jm_app_prices ((data->>'app'));

-- ---------- PingMe 平台调价记录（同步时对比旧价，发现变化写入） ----------
create table if not exists public.jm_price_changes (
  id text primary key,
  data jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------- 全局设置（资费、额度） ----------
create table if not exists public.jm_settings (
  id integer primary key check (id = 1),
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
insert into public.jm_settings (id, data)
values (1, '{"priceLock":0,"priceSub":500,"priceSms":80,"quotaDailyLock":20,"quotaMaxNumbers":10,"arrearsLimit":0,"usdRate":7.2,"pricingVersion":3}'::jsonb)
on conflict (id) do nothing;

-- ---------- 历史单行状态表（仅用于迁移旧数据） ----------
create table if not exists public.jm_state (
  id integer primary key check (id = 1),
  payload jsonb not null default '{}'::jsonb,
  version bigint not null default 0,
  updated_at timestamptz not null default now()
);

-- ---------- 权限与 RLS ----------
alter table public.jm_admins enable row level security;
alter table public.jm_admin_sessions enable row level security;
alter table public.jm_users enable row level security;
alter table public.jm_sessions enable row level security;
alter table public.jm_numbers enable row level security;
alter table public.jm_messages enable row level security;
alter table public.jm_orders enable row level security;
alter table public.jm_ledger enable row level security;
alter table public.jm_codelog enable row level security;
alter table public.jm_kyc enable row level security;
alter table public.jm_audit enable row level security;
alter table public.jm_visitors enable row level security;
alter table public.jm_app_prices enable row level security;
alter table public.jm_price_changes enable row level security;
alter table public.jm_settings enable row level security;
alter table public.jm_state enable row level security;

do $$
declare t text;
begin
  foreach t in array array[
    'jm_admins','jm_admin_sessions','jm_users','jm_sessions','jm_numbers','jm_messages',
    'jm_orders','jm_ledger','jm_codelog','jm_kyc','jm_audit','jm_visitors','jm_app_prices','jm_price_changes','jm_settings','jm_state'
  ]
  loop
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
  end loop;
end $$;
