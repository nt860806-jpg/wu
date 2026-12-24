grant delete on public.homepage_ads to authenticated;

drop policy if exists "Admins can delete homepage ads" on public.homepage_ads;
create policy "Admins can delete homepage ads"
  on public.homepage_ads for delete to authenticated
  using (lower(coalesce(auth.jwt() ->> 'email', '')) in ('asd0578236@gmail.com', 'nt860806@gmail.com'));
