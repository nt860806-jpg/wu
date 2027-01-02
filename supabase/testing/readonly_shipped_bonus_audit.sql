-- Read-only audit for the 10 frozen order × bonus-group pairs.
-- Returns no member names, emails, phone numbers, or addresses.
with target_pairs(order_id, group_name) as (
  values
    ('TW-2026-00476', '舊制特典組'),
    ('TW-2026-00482', '舊制特典組'),
    ('TW-2026-00429', 'FANS特典'),
    ('TW-2026-00432', 'FANS特典'),
    ('TW-2026-00437', 'FANS特典'),
    ('TW-2026-00437', 'MP特典'),
    ('TW-2026-00441', 'FANS特典'),
    ('TW-2026-00450', 'FANS特典'),
    ('TW-2026-00450', 'MP特典'),
    ('TW-2026-00450', 'ONCE JAPAN特典')
), order_rows as (
  select o.id, o.data
  from public.orders o
  join (select distinct order_id from target_pairs) t on t.order_id = o.id
), order_choices as (
  select o.id as order_id, choice.key as group_id, choice.value as choice_data
  from order_rows o
  cross join lateral jsonb_each(case when jsonb_typeof(o.data->'bonusCardGroupChoices') = 'object'
    then o.data->'bonusCardGroupChoices' else '{}'::jsonb end) choice
), product_groups as (
  select p.id as product_id, grp.value as group_data
  from public.products p
  cross join lateral jsonb_array_elements(case when jsonb_typeof(p.data->'bonusCardGroups') = 'array'
    then p.data->'bonusCardGroups' else '[]'::jsonb end) grp(value)
), product_allocations as (
  select pg.product_id, pg.group_data->>'id' as group_id,
         pg.group_data->>'name' as group_name,
         buyer.key as order_key, buyer.value as buyer_data,
         pg.group_data->'allocation'->'remaining' as remaining,
         pg.group_data->'inventory' as card_inventory
  from product_groups pg
  cross join lateral jsonb_each(case when jsonb_typeof(pg.group_data->'allocation'->'buyers') = 'object'
    then pg.group_data->'allocation'->'buyers' else '{}'::jsonb end) buyer
  union all
  select p.id, 'legacy', '舊制特典組', buyer.key, buyer.value,
         p.data->'bonusCardAllocation'->'remaining', p.data->'bonusCardInventory'
  from public.products p
  cross join lateral jsonb_each(case when jsonb_typeof(p.data->'bonusCardAllocation'->'buyers') = 'object'
    then p.data->'bonusCardAllocation'->'buyers' else '{}'::jsonb end) buyer
), order_item_shipping as (
  select o.id as order_id,
         jsonb_agg(jsonb_build_object(
           'productId', item.value->>'productId',
           'title', item.value->>'title',
           'quantity', item.value->'quantity',
           'shipmentProgress', item.value->'shipmentProgress'
         )) as item_records
  from order_rows o
  cross join lateral jsonb_array_elements(case when jsonb_typeof(o.data->'items') = 'array'
    then o.data->'items' else '[]'::jsonb end) item(value)
  group by o.id
)
select
  t.order_id,
  t.group_name,
  coalesce(c.group_id, pa.group_id) as group_id,
  coalesce(c.choice_data->'receivedMembers', pa.buyer_data->'received') as actual_cards,
  case when coalesce(c.choice_data->'receivedMembers', pa.buyer_data->'received') is null then null
    else jsonb_array_length(coalesce(c.choice_data->'receivedMembers', pa.buyer_data->'received')) end as actual_card_count,
  coalesce(c.choice_data->'notes', o.data->'notes') as order_or_packing_notes,
  item_shipping.item_records,
  pa.remaining as group_remaining_inventory,
  pa.card_inventory as group_card_inventory,
  o.data->'bonusCardGroupChoices'->(c.group_id)->'allocationHistory' as allocation_history
from target_pairs t
left join order_rows o on o.id = t.order_id
left join order_item_shipping item_shipping on item_shipping.order_id = t.order_id
left join lateral (
  select oc.group_id, oc.choice_data
  from order_choices oc
  where oc.order_id = t.order_id and oc.choice_data->>'groupName' = t.group_name
  order by oc.group_id
  limit 1
) c on true
left join lateral (
  select alloc.*
  from product_allocations alloc
  where (c.group_id is not null and alloc.group_id = c.group_id
         or c.group_id is null and alloc.group_name = t.group_name)
    and (alloc.order_key = t.order_id or alloc.buyer_data->>'orderId' = t.order_id)
  order by alloc.group_id
  limit 1
) pa on true
order by t.order_id, t.group_name;

-- Optional discovery query: names only, to identify separately maintained shipping/packing/stock logs.
select table_schema, table_name
from information_schema.tables
where table_schema = 'public'
  and table_type = 'BASE TABLE'
  and table_name ~* '(stock|inventor|pack|ship|log|history|audit)'
order by table_name;
