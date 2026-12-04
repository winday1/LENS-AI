-- LENS AI — Schéma Complet Supabase (PostgreSQL + RLS)
-- Exécutez ce script dans Supabase SQL Editor pour activer la persistance cloud
-- des surveillances WATCHTOWER, de l'historique d'événements, du Web Push et de l'état LENS AI.

-- 1. État applicatif LENS AI (analyses, journal, positions démo, alertes, paramètres)
create table if not exists public.lens_app_state (
  state_key text primary key,
  payload jsonb not null,
  updated_at timestamptz not null default now()
);

-- 2. Règles de surveillance WATCHTOWER
create table if not exists public.watchtower_rules (
  id text primary key,
  asset_id text not null,
  symbol text not null,
  asset_name text not null,
  timeframe text not null default '15m',
  active boolean not null default true,
  options jsonb not null,
  events_count integer not null default 0,
  last_checked_at timestamptz null,
  last_event_at timestamptz null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_watchtower_rules_active
  on public.watchtower_rules (active, asset_id);

-- 3. Historique des événements détectés par WATCHTOWER
create table if not exists public.watchtower_events (
  id text primary key,
  rule_id text not null,
  asset_id text not null,
  symbol text not null,
  timeframe text not null,
  event_type text not null,
  title text not null,
  observed_data text not null,
  observed_price double precision null,
  ai_explanation text not null,
  severity text not null default 'info',
  linked_analysis_id text null,
  pushed_at timestamptz null,
  created_at timestamptz not null default now()
);

create index if not exists idx_watchtower_events_created_at
  on public.watchtower_events (created_at desc);

-- 4. Abonnements Web Push (notifications arrière-plan)
create table if not exists public.watchtower_push_subscriptions (
  endpoint text primary key,
  keys jsonb not null,
  user_agent text null,
  created_at timestamptz not null default now()
);

-- 5. Activation Row Level Security (RLS)
alter table public.lens_app_state enable row level security;
alter table public.watchtower_rules enable row level security;
alter table public.watchtower_events enable row level security;
alter table public.watchtower_push_subscriptions enable row level security;

-- Politiques RLS : accès complet réservé au backend (service_role)
-- et lecture/écriture contrôlée pour les utilisateurs authentifiés si besoin.
drop policy if exists "service_role_all_lens_app_state" on public.lens_app_state;
create policy "service_role_all_lens_app_state"
  on public.lens_app_state for all
  using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');

drop policy if exists "service_role_all_watchtower_rules" on public.watchtower_rules;
create policy "service_role_all_watchtower_rules"
  on public.watchtower_rules for all
  using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');

drop policy if exists "service_role_all_watchtower_events" on public.watchtower_events;
create policy "service_role_all_watchtower_events"
  on public.watchtower_events for all
  using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');

drop policy if exists "service_role_all_watchtower_push" on public.watchtower_push_subscriptions;
create policy "service_role_all_watchtower_push"
  on public.watchtower_push_subscriptions for all
  using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');
