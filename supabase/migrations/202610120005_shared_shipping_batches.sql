create table if not exists public.shipping_batches (
  id text primary key,
  data jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now(),
  constraint shipping_batches_global_row check (id = 'global')
);

alter table public.shipping_batches enable row level security;

grant select on public.shipping_batches to anon, authenticated;
grant insert, update, delete on public.shipping_batches to authenticated;

drop policy if exists "Anyone can view shipping batches" on public.shipping_batches;
create policy "Anyone can view shipping batches"
  on public.shipping_batches for select to anon, authenticated
  using (true);

drop policy if exists "Admins can manage shipping batches" on public.shipping_batches;
create policy "Admins can manage shipping batches"
  on public.shipping_batches for all to authenticated
  using (lower(coalesce(auth.jwt() ->> 'email', '')) in ('asd0578236@gmail.com', 'nt860806@gmail.com'))
  with check (lower(coalesce(auth.jwt() ->> 'email', '')) in ('asd0578236@gmail.com', 'nt860806@gmail.com'));

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'shipping_batches'
  ) then
    alter publication supabase_realtime add table public.shipping_batches;
  end if;
end $$;
