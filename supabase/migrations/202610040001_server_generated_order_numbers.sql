-- Generate unique order numbers on the server. Browser-local counters are not
-- safe when several devices submit orders at the same time.
create table if not exists public.order_number_counters (
  artist_code text not null,
  order_year integer not null,
  last_number integer not null,
  primary key (artist_code, order_year)
);

alter table public.order_number_counters enable row level security;
revoke all on table public.order_number_counters from public, anon, authenticated;

-- Preserve the next number when this migration is applied to a database that
-- already contains orders.
with parsed_orders as (
  select
    split_part(id, '-', 1) as artist_code,
    split_part(id, '-', 2)::integer as order_year,
    split_part(id, '-', 3)::integer as order_number
  from public.orders
  where id ~ '^[A-Z0-9]+-[0-9]{4}-[0-9]+$'
)
insert into public.order_number_counters (artist_code, order_year, last_number)
select artist_code, order_year, max(order_number)
from parsed_orders
group by artist_code, order_year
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
         coalesce(bool_or(coalesce((item.value ->> 'quantity')::integer, 0) < 1 or (item.value ->> 'quantity')::integer > 99), false)
    into v_valid_item_count, v_subtotal, v_invalid_quantity
    from jsonb_array_elements(p_order -> 'items') as item(value)
    join public.products as product on product.id = item.value ->> 'productId'
   where coalesce(product.archived, false) = false;
  if v_item_count = 0 or v_valid_item_count <> v_item_count or v_invalid_quantity then
    raise exception '商品已下架或訂單品項資料無效，請重新整理購物車';
  end if;
  if v_wallet_apply > v_subtotal then
    raise exception '購物金折抵金額超過商品金額';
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
  v_data := p_order || jsonb_build_object(
    'id', v_order_id,
    'email', v_email,
    'totalAmount', v_subtotal - v_wallet_apply,
    'depositAmountPaid', v_subtotal - v_wallet_apply,
    'remainingAmount', 0,
    'walletCreditApplied', v_wallet_apply,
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

revoke all on function public.create_member_order(jsonb, integer) from public, anon;
grant execute on function public.create_member_order(jsonb, integer) to authenticated;
