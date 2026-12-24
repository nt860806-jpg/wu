create or replace function public.update_member_order_preferences(
  p_order_id text,
  p_notes text,
  p_pob_preference text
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
  if v_email = '' then
    raise exception '請先登入會員帳號。';
  end if;

  if length(coalesce(p_notes, '')) > 2000 or length(coalesce(p_pob_preference, '')) > 1000 then
    raise exception '備註或特典志願內容過長。';
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id
    and lower(owner_email) = v_email
  for update;

  if not found then
    raise exception '找不到這筆會員訂單。';
  end if;

  if v_order.cancellation_status <> 'none'
     or coalesce(v_order.data ->> 'cancellationStatus', 'none') <> 'none'
     or coalesce(v_order.data ->> 'orderStatus', '') = 'cancelled' then
    raise exception '已取消的訂單無法修改。';
  end if;

  if not (coalesce(v_order.data ->> 'orderStatus', '') = any(v_editable_statuses)) then
    raise exception '訂單已下單，備註與特典志願無法修改。';
  end if;

  for v_campaign_status in
    select value from jsonb_each_text(coalesce(v_order.data -> 'campaignStatuses', '{}'::jsonb))
  loop
    if not (v_campaign_status = any(v_editable_statuses)) then
      raise exception '訂單已下單，備註與特典志願無法修改。';
    end if;
  end loop;

  update public.orders
  set data = jsonb_set(
        jsonb_set(coalesce(data, '{}'::jsonb), '{notes}', to_jsonb(btrim(coalesce(p_notes, ''))), true),
        '{pobPreference}', to_jsonb(btrim(coalesce(p_pob_preference, ''))), true
      ),
      updated_at = now()
  where id = p_order_id
  returning data into v_updated_data;

  return v_updated_data;
end;
$$;

revoke all on function public.update_member_order_preferences(text, text, text) from public, anon;
grant execute on function public.update_member_order_preferences(text, text, text) to authenticated;
