-- Per-member inventory caps are independent of (and may coexist with) the
-- existing product-wide stockLimit.
create or replace function public.enforce_product_member_stock_limits()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cap record;
  v_sold integer;
  v_requested integer;
  v_title text;
begin
  if coalesce(jsonb_typeof(new.data -> 'items'), '') <> 'array' then
    return new;
  end if;

  -- Serialize competing orders for the same products in a stable order.
  perform product.id
    from public.products as product
    join (
      select distinct item.value ->> 'productId' as product_id
        from jsonb_array_elements(new.data -> 'items') as item(value)
    ) as requested on requested.product_id = product.id
   order by product.id
   for update of product;

  for v_cap in
    select product.id as product_id,
           coalesce(product.data ->> 'title', '商品') as product_title,
           cap.key as member_option,
           cap.value::integer as stock_limit
      from public.products as product
      cross join lateral jsonb_each_text(coalesce(product.data -> 'memberStockLimits', '{}'::jsonb)) as cap
     where product.id in (
       select item.value ->> 'productId'
         from jsonb_array_elements(new.data -> 'items') as item(value)
     )
     order by product.id, cap.key
  loop
    select coalesce(sum((item.value ->> 'quantity')::integer), 0)::integer
      into v_sold
      from public.orders as existing_order
      cross join lateral jsonb_array_elements(coalesce(existing_order.data -> 'items', '[]'::jsonb)) as item(value)
     where coalesce(existing_order.data ->> 'orderStatus', '') <> 'cancelled'
       and coalesce(existing_order.cancellation_status, 'none') = 'none'
       and item.value ->> 'productId' = v_cap.product_id
       and item.value ->> 'selectedMember' = v_cap.member_option;

    select coalesce(sum((item.value ->> 'quantity')::integer), 0)::integer
      into v_requested
      from jsonb_array_elements(new.data -> 'items') as item(value)
     where item.value ->> 'productId' = v_cap.product_id
       and item.value ->> 'selectedMember' = v_cap.member_option;

    if v_sold + v_requested > v_cap.stock_limit then
      raise exception '「%」的「%」款限量已不足，請返回購物車調整數量。', v_cap.product_title, v_cap.member_option;
    end if;
  end loop;

  return new;
end;
$$;

revoke all on function public.enforce_product_member_stock_limits() from public, anon, authenticated;
drop trigger if exists enforce_product_member_stock_limits_before_order_insert on public.orders;
create trigger enforce_product_member_stock_limits_before_order_insert
before insert on public.orders
for each row execute function public.enforce_product_member_stock_limits();

-- Return aggregate quantities only. No customer or order details are exposed.
create or replace function public.get_public_product_member_inventory()
returns table(
  product_id text,
  member_option text,
  stock_limit integer,
  sold_quantity integer,
  remaining_quantity integer
)
language sql
stable
security definer
set search_path = public
as $$
  select product.id,
         cap.key,
         cap.value::integer,
         coalesce(sold.quantity, 0)::integer,
         greatest(cap.value::integer - coalesce(sold.quantity, 0)::integer, 0)
    from public.products as product
    cross join lateral jsonb_each_text(coalesce(product.data -> 'memberStockLimits', '{}'::jsonb)) as cap
    left join lateral (
      select sum((item.value ->> 'quantity')::integer) as quantity
        from public.orders as existing_order
        cross join lateral jsonb_array_elements(coalesce(existing_order.data -> 'items', '[]'::jsonb)) as item(value)
       where coalesce(existing_order.data ->> 'orderStatus', '') <> 'cancelled'
         and coalesce(existing_order.cancellation_status, 'none') = 'none'
         and item.value ->> 'productId' = product.id
         and item.value ->> 'selectedMember' = cap.key
    ) as sold on true
   where coalesce(product.archived, false) = false;
$$;

revoke all on function public.get_public_product_member_inventory() from public;
grant execute on function public.get_public_product_member_inventory() to anon, authenticated;
