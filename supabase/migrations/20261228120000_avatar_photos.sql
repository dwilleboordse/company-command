-- Team photos on the org chart (28 Dec 2026).
-- The site has always sent profile photos to a bucket called "avatars", but the bucket was never made, so every upload failed.
-- One file per person, named by their account id. Public means a photo opens by its full link; nobody can list the bucket.
-- Safe to run again.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- An active person can add and replace their own photo and nobody else's. Replacing needs read, add and change.
drop policy if exists "Own photo: read" on storage.objects;
create policy "Own photo: read" on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and name = (select auth.uid())::text and (select private.is_active_account()));

drop policy if exists "Own photo: add" on storage.objects;
create policy "Own photo: add" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and name = (select auth.uid())::text and (select private.is_active_account()));

drop policy if exists "Own photo: change" on storage.objects;
create policy "Own photo: change" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and name = (select auth.uid())::text and (select private.is_active_account()))
  with check (bucket_id = 'avatars' and name = (select auth.uid())::text and (select private.is_active_account()));
