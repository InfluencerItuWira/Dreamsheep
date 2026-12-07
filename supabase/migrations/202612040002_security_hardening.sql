-- Supabase security/performance hardening.
revoke execute on function public.is_admin() from anon, authenticated;
revoke execute on function public.can_access_farm(uuid) from anon, authenticated;

drop policy if exists profiles_admin_write on public.profiles;
drop policy if exists farms_admin_write on public.farms;
drop policy if exists members_admin_write on public.farm_members;
drop policy if exists devices_admin_write on public.devices;

create policy profiles_admin_insert on public.profiles for insert with check ((select public.is_admin()));
create policy profiles_admin_update on public.profiles for update using ((select public.is_admin())) with check ((select public.is_admin()));
create policy profiles_admin_delete on public.profiles for delete using ((select public.is_admin()));
create policy farms_admin_insert on public.farms for insert with check ((select public.is_admin()));
create policy farms_admin_update on public.farms for update using ((select public.is_admin())) with check ((select public.is_admin()));
create policy farms_admin_delete on public.farms for delete using ((select public.is_admin()));
create policy members_admin_insert on public.farm_members for insert with check ((select public.is_admin()));
create policy members_admin_update on public.farm_members for update using ((select public.is_admin())) with check ((select public.is_admin()));
create policy members_admin_delete on public.farm_members for delete using ((select public.is_admin()));
create policy devices_admin_insert on public.devices for insert with check ((select public.is_admin()));
create policy devices_admin_update on public.devices for update using ((select public.is_admin())) with check ((select public.is_admin()));
create policy devices_admin_delete on public.devices for delete using ((select public.is_admin()));

drop policy if exists profiles_self_read on public.profiles;
drop policy if exists members_read on public.farm_members;
drop policy if exists farms_member_read on public.farms;
drop policy if exists devices_read on public.devices;
drop policy if exists telemetry_read on public.telemetry;
drop policy if exists commands_read on public.commands;
drop policy if exists commands_create on public.commands;
drop policy if exists notifications_read on public.notifications;
drop policy if exists notifications_update on public.notifications;
drop policy if exists audit_admin_read on public.audit_log;

create policy profiles_self_read on public.profiles for select using (id = (select auth.uid()) or (select public.is_admin()));
create policy members_read on public.farm_members for select using (user_id = (select auth.uid()) or (select public.is_admin()));
create policy farms_member_read on public.farms for select using ((select public.can_access_farm(id)));
create policy devices_read on public.devices for select using ((select public.can_access_farm(farm_id)));
create policy telemetry_read on public.telemetry for select using (exists (select 1 from public.devices d where d.id = telemetry.device_id and (select public.can_access_farm(d.farm_id))));
create policy commands_read on public.commands for select using (requested_by = (select auth.uid()) or exists (select 1 from public.devices d where d.id = commands.device_id and (select public.can_access_farm(d.farm_id))));
create policy commands_create on public.commands for insert with check (requested_by = (select auth.uid()) and exists (select 1 from public.devices d where d.id = commands.device_id and (select public.can_access_farm(d.farm_id))));
create policy notifications_read on public.notifications for select using (user_id = (select auth.uid()) or (select public.is_admin()));
create policy notifications_update on public.notifications for update using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy audit_admin_read on public.audit_log for select using ((select public.is_admin()));
