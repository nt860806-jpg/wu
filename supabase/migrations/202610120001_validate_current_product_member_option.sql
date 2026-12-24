-- A cart can keep a removed member option in browser storage. Validate the
-- selected option against the live product catalog at the database boundary.
create or replace function public.validate_order_product_member_options()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_item jsonb;
  v_selected_member text;
  v_member_options jsonb;
  v_product_title text;
begin
  if coalesce(jsonb_typeof(new.data -> 'items'), '') <> 'array' then
    return new;
  end if;

  for v_item in select value from jsonb_array_elements(new.data -> 'items')
  loop
    v_selected_member := nullif(btrim(v_item ->> 'selectedMember'), '');
    if v_selected_member is null then
      continue;
    end if;

    select product.data -> 'memberOptions', coalesce(product.data ->> 'title', '商品')
      into v_member_options, v_product_title
      from public.products as product
     where product.id = v_item ->> 'productId'
       and coalesce(product.archived, false) = false;

    if not coalesce(jsonb_typeof(v_member_options) = 'array', false)
       or not exists (
         select 1
           from jsonb_array_elements_text(coalesce(v_member_options, '[]'::jsonb)) as option(value)
          where option.value = v_selected_member
       ) then
      raise exception '「%」的選項「%」已下架，請回購物車移除後重新選購。', v_product_title, v_selected_member;
    end if;
  end loop;

  return new;
end;
$$;

revoke all on function public.validate_order_product_member_options() from public, anon, authenticated;

drop trigger if exists orders_validate_current_product_member_option on public.orders;
create trigger orders_validate_current_product_member_option
before insert on public.orders
for each row execute function public.validate_order_product_member_options();
