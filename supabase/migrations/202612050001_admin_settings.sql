-- Admin settings used by PWA. Apply after production_core and security_hardening.
create table if not exists public.thresholds_config (
  id boolean primary key default true check (id),
  version bigint not null default 1,
  thi_fan_on numeric not null default 75,
  thi_fan_off numeric not null default 72,
  ammonia_pump_on numeric not null default 25,
  pump_spray_duration_sec integer not null default 15 check (pump_spray_duration_sec > 0),
  pump_cooldown_min integer not null default 15 check (pump_cooldown_min >= 0),
  alert_cooldown_min integer not null default 15 check (alert_cooldown_min >= 0),
  sync_status text not null default 'SYNCED',
  updated_by uuid references public.profiles(id),
  updated_at timestamptz not null default now(),
  check (thi_fan_off < thi_fan_on)
);
create table if not exists public.firmware_releases (
  id uuid primary key default gen_random_uuid(),
  version text not null,
  target_device text not null references public.devices(id),
  file_name text not null,
  storage_path text,
  changelog text not null default '',
  sha256 text,
  ota_status text not null default 'PENDING',
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);
alter table public.thresholds_config enable row level security;
alter table public.firmware_releases enable row level security;
create policy thresholds_admin_all on public.thresholds_config for all using ((select public.is_admin())) with check ((select public.is_admin()));
create policy firmware_admin_all on public.firmware_releases for all using ((select public.is_admin())) with check ((select public.is_admin()));
create policy thresholds_member_read on public.thresholds_config for select using (auth.uid() is not null);
insert into public.thresholds_config default values on conflict (id) do nothing;
