create or replace function public.update_member_order_preferences(
  p_order_id text,
  p_notes text,
  p_pob_preference text,
  p_bonus_card_mode text,
  p_bonus_card_member_order jsonb,
  p_bonus_card_notes text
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
    or jsonb_array_length(p_bonus_card_member_order) <> 9
    or (select count(distinct value) from jsonb_array_elements_text(p_bonus_card_member_order) as value) <> 9
  ) then
    raise exception '排志願序與不代拆模式需完成 9 位不重複成員排序。';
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
  update public.orders set data = v_updated_data, updated_at = now() where id = p_order_id returning data into v_updated_data;
  return v_updated_data;
end;
$$;

revoke all on function public.update_member_order_preferences(text, text, text, text, jsonb, text) from public, anon;
grant execute on function public.update_member_order_preferences(text, text, text, text, jsonb, text) to authenticated;
