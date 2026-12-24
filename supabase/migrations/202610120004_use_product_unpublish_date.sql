-- Closing is controlled by the product's automatic unpublish date only.
-- Existing `deadline` values are legacy data and are intentionally ignored.

create or replace function public.validate_order_product_availability()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_item jsonb;
  v_product_data jsonb;
  v_archived boolean;
  v_status text;
  v_unpublish_at date;
  v_product_title text;
begin
  if coalesce(jsonb_typeof(new.data -> 'items'), '') <> 'array' then
    return new;
  end if;

  for v_item in select value from jsonb_array_elements(new.data -> 'items')
  loop
    select product.data, coalesce(product.archived, false), product.unpublish_at::date
      into v_product_data, v_archived, v_unpublish_at
      from public.products as product
     where product.id::text = v_item ->> 'productId'
     for share;

    v_product_title := coalesce(v_product_data ->> 'title', '商品');
    v_status := coalesce(v_product_data ->> 'status', '');

    if not found or v_archived or v_status not in ('active', 'closing_soon') then
      raise exception '「%」已下架或停止接單，請移除後重新選購。', v_product_title;
    end if;

    if v_unpublish_at is not null
       and (now() at time zone 'Asia/Taipei')::date > v_unpublish_at then
      raise exception '「%」已下架，請移除後重新選購。', v_product_title;
    end if;
  end loop;

  return new;
end;
$$;

revoke all on function public.validate_order_product_availability() from public, anon, authenticated;
drop trigger if exists orders_validate_product_availability on public.orders;
create trigger orders_validate_product_availability
before insert on public.orders
for each row execute function public.validate_order_product_availability();
