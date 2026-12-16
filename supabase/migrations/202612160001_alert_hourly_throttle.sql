-- 1. Tambah penanda waktu pengiriman notifikasi terakhir untuk pengingat 1 jam
alter table public.alerts
  add column if not exists last_notified_at timestamptz not null default now();

-- Backfill baris lama agar konsisten dengan opened_at
update public.alerts
set last_notified_at = opened_at
where last_notified_at is null;

-- 2. Ubah default & nilai aktif cooldown alert menjadi 60 menit (1 jam)
alter table public.thresholds_config
  alter column alert_cooldown_min set default 60;

update public.thresholds_config
set alert_cooldown_min = 60,
    updated_at = now()
where id = true;
