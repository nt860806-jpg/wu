-- Keep customer order snapshots in sync when an admin renames a product topic.
create or replace function public.sync_order_campaign_after_product_rename()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order record;
  v_data jsonb;
  v_items jsonb;
  v_statuses jsonb;
  v_amounts jsonb;
  v_old_key text;
  v_new_key text;
  v_key_value jsonb;
begin
  if old.data->>'artist' is distinct from new.data->>'artist'
     or old.data->>'campaign' is not distinct from new.data->>'campaign'
     or coalesce(old.data->>'campaign', '') = ''
     or coalesce(new.data->>'campaign', '') = '' then
    return new;
  end if;

  v_old_key := lower(btrim(old.data->>'artist')) || '::' || lower(btrim(old.data->>'campaign'));
  v_new_key := lower(btrim(new.data->>'artist')) || '::' || lower(btrim(new.data->>'campaign'));

  for v_order in
    select o.id, o.data
    from public.orders o
    where exists (
      select 1
      from jsonb_array_elements(coalesce(o.data->'items', '[]'::jsonb)) as item(value)
      where item.value->>'artist' = old.data->>'artist'
        and item.value->>'campaign' = old.data->>'campaign'
    )
  loop
    v_data := v_order.data;

    select coalesce(jsonb_agg(
      case
        when item.value->>'artist' = old.data->>'artist'
         and item.value->>'campaign' = old.data->>'campaign'
          then jsonb_set(item.value, '{campaign}', to_jsonb(new.data->>'campaign'), true)
        else item.value
      end order by item.ordinality
    ), '[]'::jsonb)
    into v_items
    from jsonb_array_elements(coalesce(v_data->'items', '[]'::jsonb)) with ordinality as item(value, ordinality);

    v_data := jsonb_set(v_data, '{items}', v_items, true);
    if v_data->>'campaign' = old.data->>'campaign' then
      v_data := jsonb_set(v_data, '{campaign}', to_jsonb(new.data->>'campaign'), true);
    end if;

    v_statuses := coalesce(v_data->'campaignStatuses', '{}'::jsonb);
    if v_statuses ? v_old_key then
      v_key_value := coalesce(v_statuses->v_new_key, v_statuses->v_old_key);
      v_statuses := v_statuses - v_old_key;
      if v_key_value is not null then
        v_statuses := jsonb_set(v_statuses, array[v_new_key], v_key_value, true);
      end if;
      v_data := jsonb_set(v_data, '{campaignStatuses}', v_statuses, true);
    end if;

    v_amounts := coalesce(v_data->'campaignSecondPaymentAmounts', '{}'::jsonb);
    if v_amounts ? v_old_key then
      v_key_value := coalesce(v_amounts->v_new_key, v_amounts->v_old_key);
      v_amounts := v_amounts - v_old_key;
      if v_key_value is not null then
        v_amounts := jsonb_set(v_amounts, array[v_new_key], v_key_value, true);
      end if;
      v_data := jsonb_set(v_data, '{campaignSecondPaymentAmounts}', v_amounts, true);
    end if;

    update public.orders
    set data = v_data,
        updated_at = now()
    where id = v_order.id;
  end loop;

  return new;
end;
$$;

drop trigger if exists products_sync_order_campaign_after_rename on public.products;
create trigger products_sync_order_campaign_after_rename
after update of data on public.products
for each row execute function public.sync_order_campaign_after_product_rename();
