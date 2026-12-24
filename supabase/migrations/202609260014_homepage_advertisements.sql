create table if not exists public.homepage_ads (
  id uuid primary key default gen_random_uuid(),
  image_url text not null,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.homepage_ads enable row level security;
grant select on public.homepage_ads to anon, authenticated;
grant insert, update on public.homepage_ads to authenticated;

drop policy if exists "Public can view active homepage ads" on public.homepage_ads;
create policy "Public can view active homepage ads"
  on public.homepage_ads for select to anon, authenticated
  using (
    is_active
    or lower(coalesce(auth.jwt() ->> 'email', '')) in ('asd0578236@gmail.com', 'nt860806@gmail.com')
  );

drop policy if exists "Admins can insert homepage ads" on public.homepage_ads;
create policy "Admins can insert homepage ads"
  on public.homepage_ads for insert to authenticated
  with check (lower(coalesce(auth.jwt() ->> 'email', '')) in ('asd0578236@gmail.com', 'nt860806@gmail.com'));

drop policy if exists "Admins can update homepage ads" on public.homepage_ads;
create policy "Admins can update homepage ads"
  on public.homepage_ads for update to authenticated
  using (lower(coalesce(auth.jwt() ->> 'email', '')) in ('asd0578236@gmail.com', 'nt860806@gmail.com'))
  with check (lower(coalesce(auth.jwt() ->> 'email', '')) in ('asd0578236@gmail.com', 'nt860806@gmail.com'));
