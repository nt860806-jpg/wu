-- Enforce product closing times at the database boundary so a stale browser
-- cart or a customer submitting right at the cutoff cannot create an order.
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
  v_deadline text;
  v_deadline_at timestamptz;
  v_product_title text;
begin
  if coalesce(jsonb_typeof(new.data -> 'items'), '') <> 'array' then
    return new;
  end if;

  for v_item in select value from jsonb_array_elements(new.data -> 'items')
  loop
    select product.data, coalesce(product.archived, false)
      into v_product_data, v_archived
      from public.products as product
     where product.id = v_item ->> 'productId'
     for share;

    v_product_title := coalesce(v_product_data ->> 'title', '商品');
    v_status := coalesce(v_product_data ->> 'status', '');

    if not found or v_archived or v_status not in ('active', 'closing_soon') then
      raise exception '「%」已下架或停止接單，請移除後重新選購。', v_product_title;
    end if;

    v_deadline := nullif(btrim(v_product_data ->> 'deadline'), '');
    v_deadline_at := null;
    if v_deadline ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
      v_deadline_at := ((v_deadline::date + time '23:59:59') at time zone 'Asia/Taipei');
    elsif v_deadline ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}[T ][0-9]{2}:[0-9]{2}(:[0-9]{2}(\.[0-9]+)?)?(Z|[+-][0-9]{2}:[0-9]{2})$' then
      v_deadline_at := v_deadline::timestamptz;
    elsif v_deadline ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}[T ][0-9]{2}:[0-9]{2}(:[0-9]{2}(\.[0-9]+)?)?$' then
      v_deadline_at := v_deadline::timestamp without time zone at time zone 'Asia/Taipei';
    end if;

    if v_deadline_at is not null and now() > v_deadline_at then
      raise exception '「%」已超過結單時間，請移除後重新選購。', v_product_title;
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
