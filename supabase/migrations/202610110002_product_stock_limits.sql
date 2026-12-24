-- Enforce optional total stock for all order creation paths. Lock product rows
-- so simultaneous checkouts serialize before claiming the remaining units.
create or replace function public.enforce_product_stock_limits()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_product record;
  v_sold integer;
  v_requested integer;
begin
  if coalesce(jsonb_typeof(new.data -> 'items'), '') <> 'array' then
    return new;
  end if;

  perform product.id
    from public.products as product
    join (
      select distinct item.value ->> 'productId' as product_id
        from jsonb_array_elements(new.data -> 'items') as item(value)
    ) as requested on requested.product_id = product.id
   order by product.id
   for update of product;

  for v_product in
    select product.id, (product.data ->> 'stockLimit')::integer as stock_limit
      from public.products as product
     where product.id in (
       select item.value ->> 'productId'
         from jsonb_array_elements(new.data -> 'items') as item(value)
     )
       and nullif(product.data ->> 'stockLimit', '') is not null
     order by product.id
  loop
    select coalesce(sum((item.value ->> 'quantity')::integer), 0)::integer
      into v_sold
      from public.orders as existing_order
      cross join lateral jsonb_array_elements(coalesce(existing_order.data -> 'items', '[]'::jsonb)) as item(value)
     where coalesce(existing_order.data ->> 'orderStatus', '') <> 'cancelled'
       and coalesce(existing_order.cancellation_status, 'none') = 'none'
       and item.value ->> 'productId' = v_product.id;

    select coalesce(sum((item.value ->> 'quantity')::integer), 0)::integer
      into v_requested
      from jsonb_array_elements(new.data -> 'items') as item(value)
     where item.value ->> 'productId' = v_product.id;

    if v_sold + v_requested > v_product.stock_limit then
      raise exception '商品限量已不足，請返回購物車調整數量後再試';
    end if;
  end loop;
  return new;
end;
$$;

drop trigger if exists enforce_product_stock_limits_before_order_insert on public.orders;
create trigger enforce_product_stock_limits_before_order_insert
before insert on public.orders
for each row execute function public.enforce_product_stock_limits();

-- This exposes only aggregate stock numbers, never customer or order details.
create or replace function public.get_public_product_inventory()
returns table(product_id text, stock_limit integer, sold_quantity integer, remaining_quantity integer)
language sql
stable
security definer
set search_path = public
as $$
  select product.id,
         (product.data ->> 'stockLimit')::integer,
         coalesce(sold.quantity, 0)::integer,
         greatest((product.data ->> 'stockLimit')::integer - coalesce(sold.quantity, 0)::integer, 0)
    from public.products as product
    left join lateral (
      select sum((item.value ->> 'quantity')::integer) as quantity
        from public.orders as existing_order
        cross join lateral jsonb_array_elements(coalesce(existing_order.data -> 'items', '[]'::jsonb)) as item(value)
       where coalesce(existing_order.data ->> 'orderStatus', '') <> 'cancelled'
         and coalesce(existing_order.cancellation_status, 'none') = 'none'
         and item.value ->> 'productId' = product.id
    ) as sold on true
   where nullif(product.data ->> 'stockLimit', '') is not null
     and coalesce(product.archived, false) = false;
$$;

revoke all on function public.get_public_product_inventory() from public;
grant execute on function public.get_public_product_inventory() to anon, authenticated;
