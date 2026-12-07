-- Production gates: account lifecycle and private OTA storage.
alter table public.profiles add column if not exists is_active boolean not null default true;
alter table public.profiles add column if not exists whatsapp_number text not null default '';
alter table public.profiles add column if not exists receive_wa_alerts boolean not null default false;

insert into storage.buckets (id, name, public)
values ('firmware-bins', 'firmware-bins', false)
on conflict (id) do nothing;

create policy firmware_storage_admin_select on storage.objects for select
using (bucket_id = 'firmware-bins' and (select public.is_admin()));
create policy firmware_storage_admin_insert on storage.objects for insert
with check (bucket_id = 'firmware-bins' and (select public.is_admin()));
create policy firmware_storage_admin_delete on storage.objects for delete
using (bucket_id = 'firmware-bins' and (select public.is_admin()));
