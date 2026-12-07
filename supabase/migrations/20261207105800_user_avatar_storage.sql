-- T311: Custom user avatar metadata + Supabase Storage bucket & owner-scoped RLS.
alter table public.profiles add column if not exists avatar_url text not null default '';
alter table public.profiles add column if not exists avatar_updated_at timestamptz;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'avatars',
  'avatars',
  true,
  102400,
  array['image/webp', 'image/jpeg', 'image/png']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists avatars_public_read on storage.objects;
create policy avatars_public_read on storage.objects
for select
using (bucket_id = 'avatars');

drop policy if exists avatars_owner_insert on storage.objects;
create policy avatars_owner_insert on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'avatars'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

drop policy if exists avatars_owner_update on storage.objects;
create policy avatars_owner_update on storage.objects
for update
to authenticated
using (
  bucket_id = 'avatars'
  and (storage.foldername(name))[1] = (select auth.uid())::text
)
with check (
  bucket_id = 'avatars'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

drop policy if exists avatars_owner_delete on storage.objects;
create policy avatars_owner_delete on storage.objects
for delete
to authenticated
using (
  bucket_id = 'avatars'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

create or replace function public.set_own_avatar(new_avatar_url text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  cleaned text := btrim(coalesce(new_avatar_url, ''));
begin
  if uid is null then
    raise exception 'Authentication required';
  end if;

  if cleaned <> '' and cleaned !~ ('^https://[^/]+/storage/v1/object/public/avatars/' || uid::text || '/avatar\.(webp|jpg)(\?v=[0-9]+)?$') then
    raise exception 'Invalid avatar URL for current user';
  end if;

  update public.profiles
  set
    avatar_url = cleaned,
    avatar_updated_at = case when cleaned = '' then null else now() end,
    updated_at = now()
  where id = uid;

  if not found then
    raise exception 'Profile not found';
  end if;

  return cleaned;
end;
$$;

revoke all on function public.set_own_avatar(text) from public, anon;
grant execute on function public.set_own_avatar(text) to authenticated;
