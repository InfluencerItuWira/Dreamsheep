grant execute on function public.is_admin() to authenticated;
grant execute on function public.can_access_farm(uuid) to authenticated;
revoke execute on function public.is_admin() from anon;
revoke execute on function public.can_access_farm(uuid) from anon;
