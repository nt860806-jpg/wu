-- Restore the full release's server-generated order numbering and keep the shipping reserve behavior.
alter table public.products add column if not exists deduct_shipping_to_second_payment boolean not null default false;
update public.products set deduct_shipping_to_second_payment = (data -> 'deductShippingToSecondPayment') = 'true'::jsonb where data ? 'deductShippingToSecondPayment';
create table if not exists public.order_number_counters (artist_code text not null, order_year integer not null, last_number integer not null, primary key (artist_code, order_year));
alter table public.order_number_counters enable row level security;
revoke all on table public.order_number_counters from public, anon, authenticated;
with parsed_orders as (
  select split_part(id, '-', 1) as artist_code, split_part(id, '-', 2)::integer as order_year,
         split_part(id, '-', 3)::integer as order_number
  from public.orders where id ~ '^[A-Z0-9]+-[0-9]{4}-[0-9]+$'
)
insert into public.order_number_counters (artist_code, order_year, last_number)
select artist_code, order_year, max(order_number) from parsed_orders group by artist_code, order_year
on conflict (artist_code, order_year) do update
set last_number = greatest(public.order_number_counters.last_number, excluded.last_number);

create or replace function public.create_member_order(p_order jsonb, p_wallet_apply integer default 0)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_artist text;
  v_artist_code text;
  v_order_year integer := extract(year from (now() at time zone 'Asia/Taipei'))::integer;
  v_order_prefix text;
  v_order_number integer;
  v_order_id text;
  v_shipping_deduction integer := 0;
  v_actual_due integer := 0;
  v_subtotal integer := 0;
  v_wallet_apply integer := greatest(coalesce(p_wallet_apply, 0), 0);
  v_balance integer;
  v_item_count integer;
  v_valid_item_count integer;
  v_invalid_quantity boolean;
  v_data jsonb;
begin
  if auth.uid() is null or v_email = '' then
    raise exception '請先登入會員再建立訂單';
  end if;
  if coalesce(jsonb_typeof(p_order -> 'items'), '') <> 'array' then
    raise exception '訂單資料不完整';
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
  if v_wallet_apply > greatest(v_subtotal - v_shipping_deduction, 0) then
    raise exception '購物金折抵金額超過可折抵商品金額';
  end if;

  select coalesce(sum(amount), 0)::integer into v_balance
  from public.wallet_transactions
  where lower(owner_email) = v_email;
  if v_wallet_apply > v_balance then
    raise exception '購物金餘額不足，請重新整理後再試';
  end if;

  v_artist := coalesce(nullif(p_order #>> '{items,0,artist}', ''), '');
  v_artist_code := case v_artist
    when 'TWICE' then 'TW'
    when 'Stray Kids' then 'SKZ'
    when 'ITZY' then 'ITZ'
    when 'NMIXX' then 'NMX'
    when 'DAY6' then 'D6'
    when 'Xdinary Heroes' then 'XH'
    else 'JYP'
  end;
  v_order_prefix := format('%s-%s-', v_artist_code, v_order_year);

  -- The unique counter row is locked/upserted atomically, so parallel checkouts
  -- cannot receive the same public order number.
  insert into public.order_number_counters (artist_code, order_year, last_number)
  values (
    v_artist_code,
    v_order_year,
    coalesce((
      select max(
        case
          when substring(id from char_length(v_order_prefix) + 1) ~ '^[0-9]+$'
            then substring(id from char_length(v_order_prefix) + 1)::integer
          else null
        end
      )
      from public.orders
      where left(id, char_length(v_order_prefix)) = v_order_prefix
    ), -1) + 1
  )
  on conflict (artist_code, order_year) do update
    set last_number = public.order_number_counters.last_number + 1
  returning last_number into v_order_number;

  v_order_id := v_order_prefix || lpad(v_order_number::text, greatest(5, char_length(v_order_number::text)), '0');
  v_actual_due := greatest(v_subtotal - v_wallet_apply - v_shipping_deduction, 0);
  v_data := p_order || jsonb_build_object(
    'id', v_order_id,
    'email', v_email,
    'totalAmount', v_actual_due,
    'depositAmountPaid', v_actual_due,
    'remainingAmount', 0,
    'walletCreditApplied', v_wallet_apply,
    'shippingDeductionAmount', v_shipping_deduction,
    'secondPaymentAmount', v_shipping_deduction,
    'cancellationStatus', 'none'
  );

  insert into public.orders (id, owner_email, data, cancellation_status)
  values (v_order_id, v_email, v_data, 'none');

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
  v_order jsonb; v_saved_order jsonb; v_results jsonb := '[]'::jsonb;
  v_wallet_remaining integer := greatest(coalesce(p_wallet_apply, 0), 0);
  v_group_subtotal integer; v_group_shipping_deduction integer; v_wallet_for_group integer;
  v_item_count integer; v_valid_item_count integer; v_invalid_quantity boolean;
begin
  if auth.uid() is null or v_email = '' then raise exception '請先登入會員再建立訂單'; end if;
  if jsonb_typeof(p_orders) <> 'array' or jsonb_array_length(p_orders) = 0 or jsonb_array_length(p_orders) > 20 then raise exception '訂單資料不完整'; end if;
  for v_order in select value from jsonb_array_elements(p_orders) loop
    if v_order ->> 'id' is null or jsonb_typeof(v_order -> 'items') <> 'array' then raise exception '訂單資料不完整'; end if;
    select jsonb_array_length(v_order -> 'items'), count(product.id)::integer,
      coalesce(sum((product.data ->> 'price')::integer * (item.value ->> 'quantity')::integer), 0)::integer,
      coalesce(bool_or(coalesce((item.value ->> 'quantity')::integer, 0) < 1 or (item.value ->> 'quantity')::integer > 99), false),
      case when coalesce(bool_or(product.deduct_shipping_to_second_payment), false) then 20 else 0 end
      into v_item_count, v_valid_item_count, v_group_subtotal, v_invalid_quantity, v_group_shipping_deduction
      from jsonb_array_elements(v_order -> 'items') as item(value)
      left join public.products as product on product.id = item.value ->> 'productId' and coalesce(product.archived, false) = false;
    if v_item_count = 0 or v_valid_item_count <> v_item_count or v_invalid_quantity then raise exception '商品已下架或訂單品項資料無效，請重新整理購物車'; end if;
    v_wallet_for_group := least(v_wallet_remaining, greatest(v_group_subtotal - v_group_shipping_deduction, 0));
    v_wallet_remaining := v_wallet_remaining - v_wallet_for_group;
    v_saved_order := public.create_member_order(v_order, v_wallet_for_group);
    v_results := v_results || jsonb_build_array(v_saved_order);
  end loop;
  if v_wallet_remaining > 0 then raise exception '購物金折抵金額超過可折抵商品金額'; end if;
  return v_results;
end;
$$;
revoke all on function public.create_member_order(jsonb, integer) from public, anon;
revoke all on function public.create_member_orders(jsonb, integer) from public, anon;
grant execute on function public.create_member_order(jsonb, integer) to authenticated;
grant execute on function public.create_member_orders(jsonb, integer) to authenticated;
