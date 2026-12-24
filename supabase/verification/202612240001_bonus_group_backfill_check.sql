-- Run after applying 202612240001_backfill_legacy_bonus_card_groups.sql.
-- Expected: missing_legacy_group_rows = 0. This is read-only.
select count(*) as missing_legacy_group_rows
from public.products product
where coalesce(product.data ->> 'bonusCardTriggerMode', case when coalesce((product.data ->> 'bonusCardThreshold')::numeric, 0) > 0 then 'spend' else 'none' end) <> 'none'
  and case when jsonb_typeof(product.data -> 'bonusCardMembers') = 'array' then jsonb_array_length(product.data -> 'bonusCardMembers') > 0 else false end
  and not exists (
    select 1
    from jsonb_array_elements(case when jsonb_typeof(product.data -> 'bonusCardGroups') = 'array' then product.data -> 'bonusCardGroups' else '[]'::jsonb end) group_row(value)
    where group_row.value ->> 'id' = 'legacy-' || coalesce(product.data ->> 'artist', '') || '-' || coalesce(product.data ->> 'campaign', '')
  );

-- Review per Artist + Campaign group counts and IDs. Product data and orders are
-- left as JSON so this query exposes the records without rewriting them.
select product.data ->> 'artist' as artist,
       product.data ->> 'campaign' as campaign,
       group_row.value ->> 'id' as group_id,
       group_row.value ->> 'name' as group_name,
       count(*) as product_copies
from public.products product
cross join lateral jsonb_array_elements(case when jsonb_typeof(product.data -> 'bonusCardGroups') = 'array' then product.data -> 'bonusCardGroups' else '[]'::jsonb end) group_row(value)
group by 1, 2, 3, 4
order by 1, 2, coalesce((min(group_row.value ->> 'displayOrder'))::integer, 0), 3;

-- Orders are intentionally untouched by the backfill migration. Inspect existing
-- legacy choices and their raw payloads before any future order conversion.
select count(*) as orders_with_legacy_bonus_fields
from public.orders
where data ?| array['bonusCardPreference', 'bonusCardMode', 'bonusCardMemberOrder', 'bonusCardEntitledQuantity'];
