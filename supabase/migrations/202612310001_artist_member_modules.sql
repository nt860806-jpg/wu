create table if not exists public.artist_member_modules (
  id text primary key,
  artist text not null unique,
  members text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint artist_member_modules_members_not_empty check (cardinality(members) > 0)
);

alter table public.artist_member_modules enable row level security;

drop policy if exists "Anyone can read artist member modules" on public.artist_member_modules;
create policy "Anyone can read artist member modules"
  on public.artist_member_modules for select to anon, authenticated
  using (true);

drop policy if exists "Admins can insert artist member modules" on public.artist_member_modules;
create policy "Admins can insert artist member modules"
  on public.artist_member_modules for insert to authenticated
  with check (lower(coalesce(auth.jwt() ->> 'email', '')) in ('nt860806@gmail.com', 'asd0578236@gmail.com'));

drop policy if exists "Admins can update artist member modules" on public.artist_member_modules;
create policy "Admins can update artist member modules"
  on public.artist_member_modules for update to authenticated
  using (lower(coalesce(auth.jwt() ->> 'email', '')) in ('nt860806@gmail.com', 'asd0578236@gmail.com'))
  with check (lower(coalesce(auth.jwt() ->> 'email', '')) in ('nt860806@gmail.com', 'asd0578236@gmail.com'));

drop policy if exists "Admins can delete artist member modules" on public.artist_member_modules;
create policy "Admins can delete artist member modules"
  on public.artist_member_modules for delete to authenticated
  using (lower(coalesce(auth.jwt() ->> 'email', '')) in ('nt860806@gmail.com', 'asd0578236@gmail.com'));

grant select on public.artist_member_modules to anon, authenticated;
grant insert, update, delete on public.artist_member_modules to authenticated;

insert into public.artist_member_modules (id, artist, members)
values
  ('twice', 'TWICE', array['娜璉', '定延', 'Momo', 'Sana', '志效', 'Mina', '多賢', '彩瑛', '子瑜']),
  ('stray-kids', 'Stray Kids', array['方燦', 'Lee Know', '彰彬', '鉉辰', 'Han', 'Felix', '昇玟', 'I.N']),
  ('nmixx', 'NMIXX', array['海嫄', 'Lily', '薛侖', 'BAE', '智佑', '圭珍']),
  ('itzy', 'ITZY', array['禮志', 'Lia', '留真', '彩領', '有娜']),
  ('iu', 'IU', array['IU'])
on conflict (id) do nothing;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'artist_member_modules'
     ) then
    alter publication supabase_realtime add table public.artist_member_modules;
  end if;
end $$;
