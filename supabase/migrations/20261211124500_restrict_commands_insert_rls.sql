-- Restrict sensitive command inserts (OTA & config) to admin users only.
drop policy if exists commands_create on public.commands;

create policy commands_create on public.commands
  for insert
  with check (
    requested_by = (select auth.uid())
    and (
      case
        when actuator in ('ota', 'config') then (select public.is_admin())
        else exists (
          select 1
          from public.devices d
          where d.id = commands.device_id
            and (select public.can_access_farm(d.farm_id))
        )
      end
    )
  );
