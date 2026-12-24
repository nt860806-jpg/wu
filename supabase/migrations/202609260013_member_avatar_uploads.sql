create policy "Members can upload their own avatars"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'product-images'
    and (storage.foldername(name))[1] = 'member-avatars'
    and (storage.foldername(name))[2] = auth.uid()::text
  );
