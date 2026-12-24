drop function if exists public.update_member_order_preferences(text, text, text, text, jsonb, text, jsonb);

create function public.update_member_order_preferences(
  p_order_id text,
  p_notes text,
  p_pob_preference text,
  p_bonus_card_mode text,
  p_bonus_card_member_order jsonb,
  p_bonus_card_notes text,
  p_random_preferences jsonb default '[]'::jsonb,
  p_bonus_card_group_choices jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_order public.orders%rowtype;
  v_campaign_status text;
  v_updated_data jsonb;
  v_item jsonb;
  v_item_index integer;
  v_choice text;
  v_preference_order jsonb;
  v_try_full_set boolean;
  v_product public.products%rowtype;
  v_members jsonb;
  v_expected_members integer;
  v_group record;
  v_group_choice jsonb;
  v_group_id text;
  v_group_members jsonb;
  v_group_member_count integer;
  v_editable_statuses text[] := array[
    'order_created', 'pending_payment', 'payment_verifying',
    'paid_verifying', 'confirmed', 'procuring'
  ];
begin
  if v_email = '' then raise exception '請先登入會員帳號。'; end if;
  if length(coalesce(p_notes, '')) > 2000 or length(coalesce(p_pob_preference, '')) > 1000 or length(coalesce(p_bonus_card_notes, '')) > 500 then
    raise exception '備註或特典志願內容過長。';
  end if;
  if p_bonus_card_mode is not null and p_bonus_card_mode not in ('preference', 'all_members', 'sealed') then
    raise exception '滿額卡模式無效。';
  end if;
  if p_bonus_card_mode in ('preference', 'sealed') and (
    jsonb_typeof(p_bonus_card_member_order) <> 'array'
    or (select count(distinct member) from jsonb_array_elements_text(coalesce(p_bonus_card_member_order, '[]'::jsonb)) as supplied(member)) <> jsonb_array_length(coalesce(p_bonus_card_member_order, '[]'::jsonb))
  ) then
    raise exception '排志願序與不代拆模式需完成 9 位不重複成員排序。';
  end if;
  if p_random_preferences is not null and jsonb_typeof(p_random_preferences) <> 'array' then
    raise exception '隨機商品志願格式無效。';
  end if;
  if p_bonus_card_group_choices is not null and jsonb_typeof(p_bonus_card_group_choices) <> 'object' then
    raise exception '滿額卡特典組資料格式無效。';
  end if;

  select * into v_order from public.orders
  where id = p_order_id and lower(owner_email) = v_email for update;
  if not found then raise exception '找不到這筆會員訂單。'; end if;
  if v_order.cancellation_status <> 'none'
     or coalesce(v_order.data ->> 'cancellationStatus', 'none') <> 'none'
     or coalesce(v_order.data ->> 'orderStatus', '') = 'cancelled' then
    raise exception '已取消的訂單無法修改。';
  end if;
  if not (coalesce(v_order.data ->> 'orderStatus', '') = any(v_editable_statuses)) then
    raise exception '訂單已下單，備註與特典志願無法修改。';
  end if;
  for v_campaign_status in select value from jsonb_each_text(coalesce(v_order.data -> 'campaignStatuses', '{}'::jsonb)) loop
    if not (v_campaign_status = any(v_editable_statuses)) then raise exception '訂單已下單，備註與特典志願無法修改。'; end if;
  end loop;

  if p_bonus_card_mode is not null and exists (
    select 1
    from jsonb_array_elements(coalesce(v_order.data -> 'items', '[]'::jsonb)) as item(value)
    join public.products product on product.id = item.value ->> 'productId'
    where coalesce(product.data -> 'bonusCardAllocation' ->> 'lockedAt', '') <> ''
  ) then
    raise exception '滿額卡分配已鎖定，無法修改志願。';
  end if;

  for v_group in
    select distinct group_row.value as definition
    from jsonb_array_elements(coalesce(v_order.data -> 'items', '[]'::jsonb)) as item(value)
    join public.products product on product.id = item.value ->> 'productId'
    cross join lateral jsonb_array_elements(coalesce(product.data -> 'bonusCardGroups', '[]'::jsonb)) as group_row(value)
  loop
    if not coalesce(p_bonus_card_group_choices ? (v_group.definition ->> 'id'), false) then continue; end if;
    v_group_choice := p_bonus_card_group_choices -> (v_group.definition ->> 'id');
    if coalesce(v_group.definition -> 'allocation' ->> 'lockedAt', '') <> '' then
      raise exception '特典組「%」分配已鎖定，無法修改志願。', coalesce(v_group.definition ->> 'name', '未命名');
    end if;
    if coalesce(v_group_choice ->> 'mode', '') not in ('preference', 'all_members', 'sealed') then
      raise exception '特典組「%」模式無效。', coalesce(v_group.definition ->> 'name', '未命名');
    end if;
    if v_group_choice ->> 'mode' = 'all_members' and coalesce((v_group.definition ->> 'allowAllMembers')::boolean, true) is not true then
      raise exception '特典組「%」不開放全成員選項。', coalesce(v_group.definition ->> 'name', '未命名');
    end if;
    if v_group_choice ->> 'mode' = 'sealed' and coalesce((v_group.definition ->> 'allowSealed')::boolean, true) is not true then
      raise exception '特典組「%」不開放不代拆選項。', coalesce(v_group.definition ->> 'name', '未命名');
    end if;
    v_group_members := coalesce(v_group.definition -> 'members', '[]'::jsonb);
    v_group_member_count := case when jsonb_typeof(v_group_members) = 'array' then jsonb_array_length(v_group_members) else 0 end;
    if v_group_choice ->> 'mode' in ('preference', 'sealed') and jsonb_typeof(v_group_choice -> 'memberOrder') is distinct from 'array' then
      raise exception '特典組「%」志願格式無效。', coalesce(v_group.definition ->> 'name', '未命名');
    end if;
    if v_group_choice ->> 'mode' in ('preference', 'sealed') and coalesce((v_group.definition ->> 'preferenceRequired')::boolean, true) and (
      jsonb_typeof(v_group_choice -> 'memberOrder') <> 'array'
      or jsonb_array_length(v_group_choice -> 'memberOrder') <> v_group_member_count
      or (select count(distinct member) from jsonb_array_elements_text(coalesce(v_group_choice -> 'memberOrder', '[]'::jsonb)) as supplied(member)) <> v_group_member_count
      or exists (select 1 from jsonb_array_elements_text(coalesce(v_group_choice -> 'memberOrder', '[]'::jsonb)) as supplied(member) where not (v_group_members @> to_jsonb(supplied.member)))
    ) then
      raise exception '特典組「%」需完成全部 % 位成員的不重複排序。', coalesce(v_group.definition ->> 'name', '未命名'), v_group_member_count;
    end if;
    if v_group_choice ->> 'mode' in ('preference', 'sealed') and not coalesce((v_group.definition ->> 'preferenceRequired')::boolean, true) and (
      jsonb_array_length(coalesce(v_group_choice -> 'memberOrder', '[]'::jsonb)) > v_group_member_count
      or (select count(distinct member) from jsonb_array_elements_text(coalesce(v_group_choice -> 'memberOrder', '[]'::jsonb)) as supplied(member)) <> jsonb_array_length(coalesce(v_group_choice -> 'memberOrder', '[]'::jsonb))
      or exists (select 1 from jsonb_array_elements_text(coalesce(v_group_choice -> 'memberOrder', '[]'::jsonb)) as supplied(member) where not (v_group_members @> to_jsonb(supplied.member)))
    ) then
      raise exception '特典組「%」志願需為有效且不重複的成員。', coalesce(v_group.definition ->> 'name', '未命名');
    end if;
  end loop;
  if exists (select 1 from jsonb_object_keys(coalesce(p_bonus_card_group_choices, '{}'::jsonb)) as keys(group_id) where group_id like 'legacy-%') then
    if exists (
      select 1 from jsonb_array_elements(coalesce(v_order.data -> 'items', '[]'::jsonb)) as item(value)
      join public.products product on product.id = item.value ->> 'productId'
      where coalesce(product.data -> 'bonusCardAllocation' ->> 'lockedAt', '') <> ''
    ) then raise exception '滿額卡分配已鎖定，無法修改志願。'; end if;
    for v_group_id, v_group_choice in select key, value from jsonb_each(coalesce(p_bonus_card_group_choices, '{}'::jsonb)) where key like 'legacy-%' loop
      select product.data -> 'bonusCardMembers'
        into v_group_members
      from jsonb_array_elements(coalesce(v_order.data -> 'items', '[]'::jsonb)) as item(value)
      join public.products product on product.id = item.value ->> 'productId'
      where 'legacy-' || coalesce(product.data ->> 'artist', '') || '-' || coalesce(product.data ->> 'campaign', '') = v_group_id
        and jsonb_typeof(product.data -> 'bonusCardMembers') = 'array'
      limit 1;
      v_group_member_count := case when jsonb_typeof(v_group_members) = 'array' then jsonb_array_length(v_group_members) else 9 end;
      if v_group_choice ->> 'mode' in ('preference', 'sealed') and (
        jsonb_typeof(v_group_choice -> 'memberOrder') <> 'array'
        or jsonb_array_length(coalesce(v_group_choice -> 'memberOrder', '[]'::jsonb)) <> v_group_member_count
        or (select count(distinct member) from jsonb_array_elements_text(coalesce(v_group_choice -> 'memberOrder', '[]'::jsonb)) as supplied(member)) <> v_group_member_count
        or exists (select 1 from jsonb_array_elements_text(coalesce(v_group_choice -> 'memberOrder', '[]'::jsonb)) as supplied(member) where not (coalesce(v_group_members, '[]'::jsonb) @> to_jsonb(supplied.member)))
      ) then raise exception '舊制特典組需完成全部 % 位成員的不重複排序。', v_group_member_count; end if;
    end loop;
  end if;

  v_updated_data := jsonb_set(
    jsonb_set(coalesce(v_order.data, '{}'::jsonb), '{notes}', to_jsonb(btrim(coalesce(p_notes, ''))), true),
    '{pobPreference}', to_jsonb(btrim(coalesce(p_pob_preference, ''))), true
  );
  if p_bonus_card_mode is not null then
    v_updated_data := jsonb_set(v_updated_data, '{bonusCardMode}', to_jsonb(p_bonus_card_mode), true);
    v_updated_data := jsonb_set(v_updated_data, '{bonusCardMemberOrder}', coalesce(p_bonus_card_member_order, '[]'::jsonb), true);
    v_updated_data := jsonb_set(v_updated_data, '{bonusCardNotes}', to_jsonb(nullif(btrim(coalesce(p_bonus_card_notes, '')), '')), true);
    v_updated_data := jsonb_set(v_updated_data, '{bonusCardPreference}', to_jsonb(btrim(coalesce(p_pob_preference, ''))), true);
  end if;
  if p_bonus_card_group_choices is not null and p_bonus_card_group_choices <> '{}'::jsonb then
    v_updated_data := jsonb_set(v_updated_data, '{bonusCardGroupChoices}', p_bonus_card_group_choices, true);
  end if;

  for v_item in select value from jsonb_array_elements(coalesce(p_random_preferences, '[]'::jsonb)) loop
    v_item_index := (v_item ->> 'itemIndex')::integer;
    v_choice := v_item ->> 'choice';
    v_preference_order := coalesce(v_item -> 'preferenceOrder', '[]'::jsonb);
    v_try_full_set := coalesce((v_item ->> 'tryFullSet')::boolean, false);
    if v_item_index < 0 or v_item_index >= jsonb_array_length(coalesce(v_updated_data -> 'items', '[]'::jsonb)) then
      raise exception '隨機商品項目不存在。';
    end if;
    select * into v_product from public.products
    where id = v_updated_data -> 'items' -> v_item_index ->> 'productId';
    if not found or coalesce((v_product.data ->> 'is_random_item')::boolean, false) is not true then
      raise exception '此訂單項目不是可設定的隨機商品。';
    end if;
    if coalesce(v_product.data ->> 'randomAllocationLockedAt', '') <> '' then
      raise exception '隨機商品分配已鎖定，無法修改志願。';
    end if;
    if v_choice not in ('open', 'sealed') or jsonb_typeof(v_preference_order) <> 'array' then
      raise exception '隨機商品代拆選項無效。';
    end if;
    if v_choice = 'open' then
      v_members := coalesce(v_product.data -> 'memberOptions', '[]'::jsonb);
      v_expected_members := case when jsonb_typeof(v_members) = 'array' and jsonb_array_length(v_members) > 0
        then jsonb_array_length(v_members) else coalesce((v_product.data ->> 'set_size')::integer, 0) end;
      if v_expected_members < 1 or jsonb_array_length(v_preference_order) <> v_expected_members
        or (select count(distinct member) from jsonb_array_elements_text(v_preference_order) as supplied(member)) <> v_expected_members
        or exists (select 1 from jsonb_array_elements_text(v_preference_order) as supplied(member) where not (v_members @> to_jsonb(supplied.member))) then
        raise exception '代拆志願需完成所有成員的不重複排序。';
      end if;
    end if;
    v_updated_data := jsonb_set(v_updated_data, array['items', v_item_index::text, 'randomOpenChoice'], to_jsonb(v_choice), true);
    v_updated_data := jsonb_set(v_updated_data, array['items', v_item_index::text, 'randomPreferenceOrder'], case when v_choice = 'sealed' then '[]'::jsonb else v_preference_order end, true);
    v_updated_data := jsonb_set(v_updated_data, array['items', v_item_index::text, 'randomTryFullSet'], to_jsonb(v_try_full_set), true);
  end loop;

  update public.orders set data = v_updated_data, updated_at = now() where id = p_order_id returning data into v_updated_data;
  return v_updated_data;
end;
$$;

revoke all on function public.update_member_order_preferences(text, text, text, text, jsonb, text, jsonb, jsonb) from public, anon;
grant execute on function public.update_member_order_preferences(text, text, text, text, jsonb, text, jsonb, jsonb) to authenticated;
