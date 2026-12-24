-- Validate and charge the optional cart-level packing add-on exactly once.
create or replace function public.create_member_order(p_order jsonb, p_wallet_apply integer default 0)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_artist text;
  v_artist_code text;
  v_order_year integer := extract(year from (now() at time zone 'Asia/Taipei'))::integer;
  v_order_prefix text;
  v_order_number integer;
  v_order_id text;
  v_shipping_deduction integer := 0;
  v_enhancement_level text := coalesce(p_order ->> 'shippingEnhancementLevel', 'none');
  v_enhancement_fee integer := coalesce((p_order ->> 'shippingEnhancementFee')::integer, 0);
  v_expected_enhancement_fee integer;
  v_actual_due integer := 0;
  v_subtotal integer := 0;
  v_wallet_apply integer := greatest(coalesce(p_wallet_apply, 0), 0);
  v_balance integer;
  v_item_count integer;
  v_valid_item_count integer;
  v_invalid_quantity boolean;
  v_data jsonb;
begin
  if auth.uid() is null or v_email = '' then raise exception '請先登入會員再建立訂單'; end if;
  if coalesce(jsonb_typeof(p_order -> 'items'), '') <> 'array' then raise exception '訂單資料不完整'; end if;

  v_expected_enhancement_fee := case v_enhancement_level
    when 'none' then 0 when 'small' then 5 when 'medium' then 15 when 'large' then 20 else null end;
  if v_expected_enhancement_fee is null or v_enhancement_fee <> v_expected_enhancement_fee then
    raise exception '加強出貨選項金額無效，請重新整理購物車';
  end if;

  v_item_count := jsonb_array_length(p_order -> 'items');
  select count(*)::integer,
         coalesce(sum((product.data ->> 'price')::integer * (item.value ->> 'quantity')::integer), 0)::integer,
         coalesce(bool_or(coalesce((item.value ->> 'quantity')::integer, 0) < 1 or (item.value ->> 'quantity')::integer > 99), false),
         case when coalesce(bool_or(product.deduct_shipping_to_second_payment), false) then 20 else 0 end
    into v_valid_item_count, v_subtotal, v_invalid_quantity, v_shipping_deduction
    from jsonb_array_elements(p_order -> 'items') as item(value)
    join public.products as product on product.id = item.value ->> 'productId'
   where coalesce(product.archived, false) = false;
  if v_item_count = 0 or v_valid_item_count <> v_item_count or v_invalid_quantity then
    raise exception '商品已下架或訂單品項資料無效，請重新整理購物車';
  end if;
  if v_wallet_apply > greatest(v_subtotal + v_enhancement_fee - v_shipping_deduction, 0) then
    raise exception '購物金折抵金額超過可折抵訂單金額';
  end if;

  select coalesce(sum(amount), 0)::integer into v_balance
    from public.wallet_transactions where lower(owner_email) = v_email;
  if v_wallet_apply > v_balance then raise exception '購物金餘額不足，請重新整理後再試'; end if;

  v_artist := coalesce(nullif(p_order #>> '{items,0,artist}', ''), '');
  v_artist_code := case v_artist when 'TWICE' then 'TW' when 'Stray Kids' then 'SKZ' when 'ITZY' then 'ITZ'
    when 'NMIXX' then 'NMX' when 'DAY6' then 'D6' when 'Xdinary Heroes' then 'XH' else 'JYP' end;
  v_order_prefix := format('%s-%s-', v_artist_code, v_order_year);
  insert into public.order_number_counters (artist_code, order_year, last_number)
  values (v_artist_code, v_order_year, coalesce((
    select max(case when substring(id from char_length(v_order_prefix) + 1) ~ '^[0-9]+$'
      then substring(id from char_length(v_order_prefix) + 1)::integer else null end)
      from public.orders where left(id, char_length(v_order_prefix)) = v_order_prefix
  ), -1) + 1)
  on conflict (artist_code, order_year) do update set last_number = public.order_number_counters.last_number + 1
  returning last_number into v_order_number;
  v_order_id := v_order_prefix || lpad(v_order_number::text, greatest(5, char_length(v_order_number::text)), '0');

  v_actual_due := greatest(v_subtotal + v_enhancement_fee - v_wallet_apply - v_shipping_deduction, 0);
  v_data := p_order || jsonb_build_object(
    'id', v_order_id, 'email', v_email, 'totalAmount', v_actual_due, 'depositAmountPaid', v_actual_due,
    'remainingAmount', 0, 'walletCreditApplied', v_wallet_apply,
    'shippingDeductionAmount', v_shipping_deduction, 'secondPaymentAmount', v_shipping_deduction,
    'shippingEnhancementLevel', v_enhancement_level, 'shippingEnhancementFee', v_enhancement_fee,
    'cancellationStatus', 'none'
  );
  insert into public.orders (id, owner_email, data, cancellation_status) values (v_order_id, v_email, v_data, 'none');
  if v_wallet_apply > 0 then
    insert into public.wallet_transactions (owner_email, order_id, amount, transaction_type, description)
    values (v_email, v_order_id, -v_wallet_apply, 'purchase_redemption', '訂單折抵購物金');
  end if;
  return v_data;
end;
$$;

create or replace function public.create_member_orders(p_orders jsonb, p_wallet_apply integer default 0)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_order jsonb;
  v_saved_order jsonb;
  v_results jsonb := '[]'::jsonb;
  v_wallet_remaining integer := greatest(coalesce(p_wallet_apply, 0), 0);
  v_wallet_for_group integer;
  v_subtotal integer;
  v_shipping_deduction integer;
  v_enhancement_level text;
  v_enhancement_fee integer;
  v_expected_fee integer;
  v_item_count integer;
  v_valid_item_count integer;
  v_invalid_quantity boolean;
  v_nonzero_fee_count integer;
begin
  if auth.uid() is null or v_email = '' then raise exception '請先登入會員再建立訂單'; end if;
  if jsonb_typeof(p_orders) <> 'array' or jsonb_array_length(p_orders) = 0 or jsonb_array_length(p_orders) > 20 then
    raise exception '訂單資料不完整';
  end if;
  select count(*)::integer into v_nonzero_fee_count
    from jsonb_array_elements(p_orders) as entry(value)
   where coalesce((entry.value ->> 'shippingEnhancementFee')::integer, 0) > 0;
  if v_nonzero_fee_count > 1 then raise exception '加強出貨只能每次結帳收取一次'; end if;

  for v_order in select value from jsonb_array_elements(p_orders) loop
    if v_order ->> 'id' is null or jsonb_typeof(v_order -> 'items') <> 'array' then raise exception '訂單資料不完整'; end if;
    v_enhancement_level := coalesce(v_order ->> 'shippingEnhancementLevel', 'none');
    v_enhancement_fee := coalesce((v_order ->> 'shippingEnhancementFee')::integer, 0);
    v_expected_fee := case v_enhancement_level when 'none' then 0 when 'small' then 5 when 'medium' then 15 when 'large' then 20 else null end;
    if v_expected_fee is null or v_enhancement_fee <> v_expected_fee then raise exception '加強出貨選項金額無效，請重新整理購物車'; end if;

    select jsonb_array_length(v_order -> 'items'), count(product.id)::integer,
      coalesce(sum((product.data ->> 'price')::integer * (item.value ->> 'quantity')::integer), 0)::integer,
      coalesce(bool_or(coalesce((item.value ->> 'quantity')::integer, 0) < 1 or (item.value ->> 'quantity')::integer > 99), false),
      case when coalesce(bool_or(product.deduct_shipping_to_second_payment), false) then 20 else 0 end
      into v_item_count, v_valid_item_count, v_subtotal, v_invalid_quantity, v_shipping_deduction
      from jsonb_array_elements(v_order -> 'items') as item(value)
      left join public.products as product on product.id = item.value ->> 'productId' and coalesce(product.archived, false) = false;
    if v_item_count = 0 or v_valid_item_count <> v_item_count or v_invalid_quantity then raise exception '商品已下架或訂單品項資料無效'; end if;
    v_wallet_for_group := least(v_wallet_remaining, greatest(v_subtotal + v_enhancement_fee - v_shipping_deduction, 0));
    v_wallet_remaining := v_wallet_remaining - v_wallet_for_group;
    v_saved_order := public.create_member_order(v_order, v_wallet_for_group);
    v_results := v_results || jsonb_build_array(v_saved_order);
  end loop;
  if v_wallet_remaining > 0 then raise exception '購物金折抵金額超過可折抵訂單金額'; end if;
  return v_results;
end;
$$;

revoke all on function public.create_member_order(jsonb, integer) from public, anon;
revoke all on function public.create_member_orders(jsonb, integer) from public, anon;
grant execute on function public.create_member_order(jsonb, integer) to authenticated;
grant execute on function public.create_member_orders(jsonb, integer) to authenticated;
