-- Base structure for product catalog storage. No product rows are inserted here.
begin;

create table if not exists public.products (
  id text primary key,
  data jsonb not null,
  unpublish_at date,
  archived boolean not null default false,
  deduct_shipping_to_second_payment boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Upgrade an existing product table without touching any product rows.
alter table public.products add column if not exists data jsonb not null default '{}'::jsonb;
alter table public.products add column if not exists unpublish_at date;
alter table public.products add column if not exists archived boolean not null default false;
alter table public.products add column if not exists deduct_shipping_to_second_payment boolean not null default false;
alter table public.products add column if not exists created_at timestamptz not null default now();
alter table public.products add column if not exists updated_at timestamptz not null default now();

alter table public.products enable row level security;
revoke all on public.products from public, anon;
grant select, insert, update, delete on public.products to authenticated;

-- Public reads move to get_product_catalog(), which strips buyer allocation data.
-- Remove older permissive direct-table policies so they cannot OR with the admin-only policy.
do $$
declare
  existing_policy record;
begin
  for existing_policy in
    select policyname from pg_policies
    where schemaname = 'public' and tablename = 'products'
  loop
    execute format('drop policy %I on public.products', existing_policy.policyname);
  end loop;
end;
$$;

create policy "Admins can manage products"
  on public.products for all to authenticated
  using (lower(coalesce(auth.jwt() ->> 'email', '')) in ('nt860806@gmail.com', 'asd0578236@gmail.com'))
  with check (lower(coalesce(auth.jwt() ->> 'email', '')) in ('nt860806@gmail.com', 'asd0578236@gmail.com'));

create or replace function public.get_product_catalog()
returns table (
  id text,
  data jsonb,
  unpublish_at text,
  archived boolean,
  deduct_shipping_to_second_payment boolean,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select product.id,
         case
           when lower(coalesce(auth.jwt() ->> 'email', '')) in ('nt860806@gmail.com', 'asd0578236@gmail.com')
             then product.data
           else
             (product.data::jsonb - 'bonusCardAllocation' - 'bonusCardAllocationHistory') ||
             jsonb_build_object(
               'bonusCardGroups', coalesce((
                 select jsonb_agg(group_row.value - 'allocation' order by group_row.ordinality)
                 from jsonb_array_elements(case
                   when jsonb_typeof(product.data::jsonb -> 'bonusCardGroups') = 'array'
                     then product.data::jsonb -> 'bonusCardGroups'
                   else '[]'::jsonb
                 end) with ordinality as group_row(value, ordinality)
               ), '[]'::jsonb)
             )
         end,
         product.unpublish_at::text,
         product.archived,
         product.deduct_shipping_to_second_payment,
         product.created_at
    from public.products product
   where not product.archived
      or lower(coalesce(auth.jwt() ->> 'email', '')) in ('nt860806@gmail.com', 'asd0578236@gmail.com')
   order by product.created_at desc, product.id;
$$;

revoke all on function public.get_product_catalog() from public;
grant execute on function public.get_product_catalog() to anon, authenticated;

commit;
