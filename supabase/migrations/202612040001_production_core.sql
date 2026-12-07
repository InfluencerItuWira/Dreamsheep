-- DREAMSHEEP production core schema.
-- Supabase Auth owns credentials; application tables own role and device assignment.

create type public.app_role as enum ('farmer', 'admin');
create type public.device_readiness as enum ('PROVISIONING', 'READY', 'UPDATING');
create type public.device_connection as enum ('CONNECTING', 'ONLINE', 'STALE', 'OFFLINE');
create type public.command_status as enum ('PENDING', 'SENT', 'ACKNOWLEDGED', 'APPLIED', 'FAILED', 'EXPIRED', 'CANCELLED', 'UNKNOWN');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  username text not null unique,
  role public.app_role not null default 'farmer',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.farms (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz not null default now()
);

create table public.farm_members (
  farm_id uuid not null references public.farms(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  primary key (farm_id, user_id)
);

create table public.devices (
  id text primary key,
  farm_id uuid not null references public.farms(id) on delete cascade,
  name text not null,
  readiness public.device_readiness not null default 'PROVISIONING',
  connection public.device_connection not null default 'CONNECTING',
  last_seen_at timestamptz,
  config_version bigint not null default 0 check (config_version >= 0),
  created_at timestamptz not null default now()
);

create table public.telemetry (
  id bigint generated always as identity primary key,
  device_id text not null references public.devices(id) on delete cascade,
  message_id uuid not null unique,
  recorded_at timestamptz not null,
  sequence bigint not null check (sequence >= 0),
  temperature_c numeric,
  humidity_percent numeric,
  thi numeric,
  ammonia_indicator numeric,
  fan_state boolean,
  pump_state boolean,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index telemetry_device_recorded_idx on public.telemetry (device_id, recorded_at desc);

create table public.commands (
  id uuid primary key default gen_random_uuid(),
  device_id text not null references public.devices(id) on delete cascade,
  actuator text not null check (actuator in ('fan', 'pump', 'config', 'ota')),
  requested_by uuid not null references public.profiles(id),
  status public.command_status not null default 'PENDING',
  payload jsonb not null,
  expires_at timestamptz not null default (now() + interval '30 seconds'),
  sent_at timestamptz,
  applied_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index commands_one_active_device_actuator_idx
  on public.commands (device_id, actuator)
  where status in ('PENDING', 'SENT', 'ACKNOWLEDGED');

create table public.alerts (
  id uuid primary key default gen_random_uuid(),
  device_id text not null references public.devices(id) on delete cascade,
  alert_type text not null,
  severity text not null check (severity in ('INFO', 'WARNING', 'CRITICAL')),
  message text not null,
  state text not null default 'OPEN' check (state in ('OPEN', 'RECOVERED')),
  opened_at timestamptz not null default now(),
  recovered_at timestamptz
);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  alert_id uuid references public.alerts(id) on delete set null,
  title text not null,
  body text not null,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null,
  target_type text not null,
  target_id text not null,
  result text not null,
  device_id text references public.devices(id) on delete set null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin') $$;

create or replace function public.can_access_farm(target_farm uuid) returns boolean
language sql stable security definer set search_path = public
as $$ select public.is_admin() or exists (select 1 from public.farm_members where farm_id = target_farm and user_id = auth.uid()) $$;

alter table public.profiles enable row level security;
alter table public.farms enable row level security;
alter table public.farm_members enable row level security;
alter table public.devices enable row level security;
alter table public.telemetry enable row level security;
alter table public.commands enable row level security;
alter table public.alerts enable row level security;
alter table public.notifications enable row level security;
alter table public.audit_log enable row level security;

create policy profiles_self_read on public.profiles for select using (id = auth.uid() or public.is_admin());
create policy profiles_admin_write on public.profiles for all using (public.is_admin()) with check (public.is_admin());
create policy farms_member_read on public.farms for select using (public.can_access_farm(id));
create policy farms_admin_write on public.farms for all using (public.is_admin()) with check (public.is_admin());
create policy members_read on public.farm_members for select using (user_id = auth.uid() or public.is_admin());
create policy members_admin_write on public.farm_members for all using (public.is_admin()) with check (public.is_admin());
create policy devices_read on public.devices for select using (public.can_access_farm(farm_id));
create policy devices_admin_write on public.devices for all using (public.is_admin()) with check (public.is_admin());
create policy telemetry_read on public.telemetry for select using (exists (select 1 from public.devices d where d.id = device_id and public.can_access_farm(d.farm_id)));
create policy commands_read on public.commands for select using (requested_by = auth.uid() or exists (select 1 from public.devices d where d.id = device_id and public.can_access_farm(d.farm_id)));
create policy commands_create on public.commands for insert with check (requested_by = auth.uid() and exists (select 1 from public.devices d where d.id = device_id and public.can_access_farm(d.farm_id)));
create policy notifications_read on public.notifications for select using (user_id = auth.uid() or public.is_admin());
create policy notifications_update on public.notifications for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy audit_admin_read on public.audit_log for select using (public.is_admin());
