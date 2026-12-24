alter table public.wallet_transactions
  drop constraint if exists wallet_transactions_transaction_type_check;

alter table public.wallet_transactions
  add constraint wallet_transactions_transaction_type_check
  check (
    transaction_type in (
      'cancellation_credit',
      'purchase_redemption',
      'refund_wallet_restore',
      'admin_top_up'
    )
    or transaction_type like 'item_cancellation_credit:%'
  );

create or replace function public.admin_cancel_order_item_to_wallet(
  p_order_id text,
  p_item_index integer,
  p_expected_item jsonb,
  p_request_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_order public.orders%rowtype;
  v_data jsonb;
  v_items jsonb;
  v_new_items jsonb;
  v_item jsonb;
  v_item_amount integer;
  v_old_subtotal integer;
  v_old_total integer;
  v_wallet_applied integer;
  v_wallet_allocated integer;
  v_new_subtotal integer;
  v_new_wallet_applied integer;
  v_new_total integer;
  v_credit_amount integer;
  v_previous_item_credits integer;
  v_transaction_type text;
  v_description text;
  v_cancelled_items jsonb;
  v_cancel_record jsonb;
  v_is_unpaid boolean;
  v_item_order_status text;
  v_cancelled_at timestamptz := now();
  v_prior_transaction public.wallet_transactions%rowtype;
begin
  if auth.uid() is null or v_email not in ('asd0578236@gmail.com', 'nt860806@gmail.com') then
    raise exception '僅限管理員取消訂單品項';
  end if;
  if p_request_id is null then
    raise exception '缺少取消請求識別碼';
  end if;

  select * into v_order
    from public.orders
   where id = p_order_id
   for update;
  if not found then
    raise exception '找不到此訂單';
  end if;
  if v_order.cancellation_status <> 'none' or coalesce(v_order.data ->> 'orderStatus', '') = 'cancelled' then
    raise exception '此訂單已取消，無法再取消品項';
  end if;

  v_transaction_type := 'item_cancellation_credit:' || p_request_id::text;
  select * into v_prior_transaction
    from public.wallet_transactions
   where order_id = p_order_id
     and transaction_type = v_transaction_type;
  if found then
    return jsonb_build_object(
      'order_data', v_order.data,
      'wallet_credit_amount', v_prior_transaction.amount,
      'already_processed', true
    );
  end if;

  v_items := v_order.data -> 'items';
  if coalesce(jsonb_typeof(v_items), '') <> 'array'
     or p_item_index < 0
     or p_item_index >= jsonb_array_length(v_items) then
    raise exception '訂單品項已更新，請重新整理後再操作';
  end if;
  v_item := v_items -> p_item_index;
  if v_item is distinct from p_expected_item then
    raise exception '訂單品項已更新，請重新整理後再操作';
  end if;

  v_item_amount := greatest(coalesce(nullif(v_item ->> 'price', '')::integer, 0), 0)
                    * greatest(coalesce(nullif(v_item ->> 'quantity', '')::integer, 0), 0);
  if v_item_amount <= 0 then
    raise exception '此品項金額無效，無法轉為購物金';
  end if;

  select coalesce(sum(greatest(coalesce(nullif(item.value ->> 'price', '')::integer, 0), 0)
                             * greatest(coalesce(nullif(item.value ->> 'quantity', '')::integer, 0), 0)), 0)::integer
    into v_old_subtotal
    from jsonb_array_elements(v_items) as item(value);
  v_old_subtotal := greatest(coalesce(nullif(v_order.data ->> 'subtotal', '')::integer, v_old_subtotal), 0);
  v_old_total := greatest(coalesce(nullif(v_order.data ->> 'totalAmount', '')::integer, v_old_subtotal), 0);
  v_wallet_applied := least(v_old_subtotal, greatest(coalesce(nullif(v_order.data ->> 'walletCreditApplied', '')::integer, 0), 0));

  v_wallet_allocated := least(
    v_item_amount,
    v_wallet_applied,
    case when v_old_subtotal > 0 then round(v_wallet_applied::numeric * v_item_amount / v_old_subtotal)::integer else 0 end
  );
  -- The visible order stage is authoritative. A stale paymentStatus value must
  -- not turn an unpaid order into a full-value wallet credit.
  v_item_order_status := coalesce(
    v_order.data -> 'campaignStatuses' ->> (
      lower(btrim(coalesce(v_item ->> 'artist', ''))) || '::' ||
      lower(btrim(coalesce(v_item ->> 'campaign', v_order.data ->> 'campaign', '')))
    ),
    v_order.data ->> 'orderStatus',
    ''
  );
  v_is_unpaid := v_item_order_status in ('order_created', 'pending_payment');
  -- An unpaid item has no cash payment to return; restore only the wallet credit
  -- that was actually charged to that item. Paid or verifying orders receive the
  -- item's full value as store credit.
  v_credit_amount := case when v_is_unpaid then v_wallet_allocated else v_item_amount end;
  v_new_subtotal := greatest(v_old_subtotal - v_item_amount, 0);
  v_new_wallet_applied := greatest(v_wallet_applied - v_wallet_allocated, 0);
  v_new_total := greatest(v_new_subtotal - v_new_wallet_applied, 0);

  select coalesce(jsonb_agg(item.value order by item.ordinality), '[]'::jsonb)
    into v_new_items
    from jsonb_array_elements(v_items) with ordinality as item(value, ordinality)
   where item.ordinality <> p_item_index + 1;

  v_description := format(
    '訂單品項取消轉購物金：%s%s × %s（訂單 %s）',
    coalesce(nullif(v_item ->> 'title', ''), '商品'),
    case when nullif(v_item ->> 'selectedMember', '') is not null then '・' || (v_item ->> 'selectedMember') else '' end,
    coalesce(nullif(v_item ->> 'quantity', ''), '1'),
    p_order_id
  );
  v_cancel_record := jsonb_build_object(
    'requestId', p_request_id,
    'item', v_item,
    'walletCreditAmount', v_credit_amount,
    'cancelledAt', v_cancelled_at,
    'cancelledBy', v_email
  );
  v_cancelled_items := coalesce(v_order.data -> 'cancelledItems', '[]'::jsonb) || jsonb_build_array(v_cancel_record);
  v_data := v_order.data || jsonb_build_object(
    'items', v_new_items,
    'cancelledItems', v_cancelled_items,
    'subtotal', v_new_subtotal,
    'walletCreditApplied', v_new_wallet_applied,
    'totalAmount', v_new_total,
    'remainingAmount', greatest(v_new_total - greatest(coalesce(nullif(v_order.data ->> 'depositAmountPaid', '')::integer, 0), 0), 0)
  );

  if jsonb_array_length(v_new_items) = 0 then
    select coalesce(sum(greatest(coalesce(nullif(record.value ->> 'walletCreditAmount', '')::integer, 0), 0)), 0)::integer
      into v_previous_item_credits
      from jsonb_array_elements(v_cancelled_items) as record(value);
    v_data := v_data || jsonb_build_object(
      'orderStatus', 'cancelled',
      'cancellationStatus', case when v_previous_item_credits > 0 then 'wallet_credited' else 'cancelled_unpaid' end,
      'cancellationReason', '所有品項均已取消。',
      'cancelledAt', v_cancelled_at,
      'cancelledBy', v_email,
      'walletCreditAmount', v_previous_item_credits
    );
  end if;

  if v_credit_amount > 0 then
    insert into public.wallet_transactions (owner_email, order_id, amount, transaction_type, description)
    values (lower(v_order.owner_email), p_order_id, v_credit_amount, v_transaction_type, v_description);
  end if;

  update public.orders
     set data = v_data,
         cancellation_status = case
           when jsonb_array_length(v_new_items) = 0 and v_previous_item_credits > 0 then 'wallet_credited'
           else v_order.cancellation_status
         end,
         updated_at = v_cancelled_at
   where id = p_order_id;

  return jsonb_build_object(
    'order_data', v_data,
    'wallet_credit_amount', v_credit_amount,
    'already_processed', false
  );
end;
$$;

revoke all on function public.admin_cancel_order_item_to_wallet(text, integer, jsonb, uuid) from public, anon;
grant execute on function public.admin_cancel_order_item_to_wallet(text, integer, jsonb, uuid) to authenticated;
