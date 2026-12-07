revoke execute on function public.is_admin() from public;
revoke execute on function public.can_access_farm(uuid) from public;

drop policy if exists thresholds_admin_all on public.thresholds_config;
drop policy if exists thresholds_member_read on public.thresholds_config;

create policy thresholds_admin_write
on public.thresholds_config
for all
using ((select public.is_admin()))
with check ((select public.is_admin()));

create policy thresholds_authenticated_read
on public.thresholds_config
for select
to authenticated
using ((select auth.uid()) is not null);
