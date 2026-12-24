-- Promote each legacy single-rule configuration to the campaign-scoped group
-- format. Legacy product fields and order JSON are intentionally left intact.
begin;

do $$
declare
  v_expected integer;
  v_backfilled integer;
begin
  select count(*) into v_expected
  from public.products product
  where coalesce(product.data ->> 'bonusCardTriggerMode', case when coalesce((product.data ->> 'bonusCardThreshold')::numeric, 0) > 0 then 'spend' else 'none' end) <> 'none'
    and case when jsonb_typeof(product.data -> 'bonusCardMembers') = 'array' then jsonb_array_length(product.data -> 'bonusCardMembers') > 0 else false end;

  update public.products product
  set data = jsonb_set(
    coalesce(product.data, '{}'::jsonb),
    '{bonusCardGroups}',
    (case when jsonb_typeof(product.data -> 'bonusCardGroups') = 'array' then product.data -> 'bonusCardGroups' else '[]'::jsonb end) || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
      'id', 'legacy-' || coalesce(product.data ->> 'artist', '') || '-' || coalesce(product.data ->> 'campaign', ''),
      'artist', product.data ->> 'artist',
      'campaign', product.data ->> 'campaign',
      'name', '舊制特典組',
      'displayOrder', 0,
      'triggerMode', case when product.data ->> 'bonusCardTriggerMode' = 'quantity' then 'quantity' else 'spend' end,
      'threshold', case when product.data ->> 'bonusCardTriggerMode' = 'quantity' then null else product.data -> 'bonusCardThreshold' end,
      'thresholdCurrency', coalesce(product.data ->> 'bonusCardThresholdCurrency', 'TWD'),
      'quantityStep', coalesce(product.data -> 'bonusCardQuantityStep', '1'::jsonb),
      'quantityAward', coalesce(product.data -> 'bonusCardQuantityAward', '1'::jsonb),
      'eligibleProductIds', case
        when product.data ->> 'bonusCardTriggerMode' = 'quantity' then coalesce(product.data -> 'bonusCardRewardProductIds', '[]'::jsonb)
        else coalesce((
          select jsonb_agg(candidate.id order by candidate.id)
          from public.products candidate
          where candidate.data ->> 'artist' = product.data ->> 'artist'
            and candidate.data ->> 'campaign' = product.data ->> 'campaign'
            and coalesce((candidate.data ->> 'bonusCardEligible')::boolean, true)
        ), '[]'::jsonb)
      end,
      'setSize', coalesce(product.data -> 'bonusCardSetSize', to_jsonb(case when jsonb_typeof(product.data -> 'bonusCardMembers') = 'array' then jsonb_array_length(product.data -> 'bonusCardMembers') else 0 end)),
      'reserveSets', coalesce(product.data -> 'bonusCardReserveSets', '0'::jsonb),
      'members', product.data -> 'bonusCardMembers',
      'cards', coalesce((select jsonb_agg(jsonb_build_object('member', member) order by member_order.ordinality) from jsonb_array_elements_text(case when jsonb_typeof(product.data -> 'bonusCardMembers') = 'array' then product.data -> 'bonusCardMembers' else '[]'::jsonb end) with ordinality as member_order(member, ordinality)), '[]'::jsonb),
      'preferenceRequired', true,
      'allowAllMembers', true,
      'allowSealed', true,
      'description', coalesce(product.data ->> 'pobDetail', ''),
      'inventory', product.data -> 'bonusCardInventory',
      'allocation', product.data -> 'bonusCardAllocation'
    ))),
    true
  )
  where coalesce(product.data ->> 'bonusCardTriggerMode', case when coalesce((product.data ->> 'bonusCardThreshold')::numeric, 0) > 0 then 'spend' else 'none' end) <> 'none'
    and case when jsonb_typeof(product.data -> 'bonusCardMembers') = 'array' then jsonb_array_length(product.data -> 'bonusCardMembers') > 0 else false end
    and not exists (
      select 1 from jsonb_array_elements(case when jsonb_typeof(product.data -> 'bonusCardGroups') = 'array' then product.data -> 'bonusCardGroups' else '[]'::jsonb end) existing(value)
      where existing.value ->> 'id' = 'legacy-' || coalesce(product.data ->> 'artist', '') || '-' || coalesce(product.data ->> 'campaign', '')
    );

  select count(*) into v_backfilled
  from public.products product
  where coalesce(product.data ->> 'bonusCardTriggerMode', case when coalesce((product.data ->> 'bonusCardThreshold')::numeric, 0) > 0 then 'spend' else 'none' end) <> 'none'
    and exists (
      select 1 from jsonb_array_elements(case when jsonb_typeof(product.data -> 'bonusCardGroups') = 'array' then product.data -> 'bonusCardGroups' else '[]'::jsonb end) group_row(value)
      where group_row.value ->> 'id' = 'legacy-' || coalesce(product.data ->> 'artist', '') || '-' || coalesce(product.data ->> 'campaign', '')
    );

  if v_expected <> v_backfilled then
    raise exception 'Legacy bonus group backfill check failed: expected %, found %', v_expected, v_backfilled;
  end if;
end;
$$;

-- Existing orders.data is not changed by this migration. Their legacy fields
-- remain the source for compatibility reads until a buyer edits their choices.
commit;
