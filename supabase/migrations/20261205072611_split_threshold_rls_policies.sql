drop policy if exists thresholds_admin_write
on public.thresholds_config;

drop policy if exists thresholds_authenticated_read
on public.thresholds_config;

create policy thresholds_authenticated_read
on public.thresholds_config
for select
to authenticated
using ((select auth.uid()) is not null);

create policy thresholds_admin_insert
on public.thresholds_config
for insert
to authenticated
with check ((select public.is_admin()));

create policy thresholds_admin_update
on public.thresholds_config
for update
to authenticated
using ((select public.is_admin()))
with check ((select public.is_admin()));

create policy thresholds_admin_delete
on public.thresholds_config
for delete
to authenticated
using ((select public.is_admin()));
