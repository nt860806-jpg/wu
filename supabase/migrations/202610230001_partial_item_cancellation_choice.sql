alter table public.wallet_transactions
  drop constraint if exists wallet_transactions_transaction_type_check;

alter table public.wallet_transactions
  add constraint wallet_transactions_transaction_type_check
  check (
    transaction_type in (
      'cancellation_credit',
      'purchase_redemption',
      'refund_wallet_restore',
      'admin_top_up',
      'admin_wallet_refund',
      'admin_manual_add',
      'admin_manual_deduct'
    )
    or transaction_type like 'item_cancellation_credit:%'
    or transaction_type like 'item_refund_wallet_restore:%'
  ) not valid;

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
  v_wallet_applied integer;
  v_wallet_allocated integer;
  v_new_subtotal integer;
  v_new_wallet_applied integer;
  v_new_total integer;
  v_credit_amount integer;
  v_transaction_type text;
  v_description text;
  v_cancelled_items jsonb;
  v_cancel_record jsonb;
  v_is_unpaid boolean;
  v_refund_eligible boolean;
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
    return jsonb_build_object('order_data', v_order.data, 'wallet_credit_amount', v_prior_transaction.amount, 'already_processed', true);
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
    raise exception '此品項金額無效，無法取消';
  end if;

  select coalesce(sum(greatest(coalesce(nullif(item.value ->> 'price', '')::integer, 0), 0)
                             * greatest(coalesce(nullif(item.value ->> 'quantity', '')::integer, 0), 0)), 0)::integer
    into v_old_subtotal
    from jsonb_array_elements(v_items) as item(value);
  v_old_subtotal := greatest(coalesce(nullif(v_order.data ->> 'subtotal', '')::integer, v_old_subtotal), 0);
  v_wallet_applied := least(v_old_subtotal, greatest(coalesce(nullif(v_order.data ->> 'walletCreditApplied', '')::integer, 0), 0));
  v_wallet_allocated := least(
    v_item_amount,
    v_wallet_applied,
    case when v_old_subtotal > 0 then round(v_wallet_applied::numeric * v_item_amount / v_old_subtotal)::integer else 0 end
  );

  v_item_order_status := coalesce(
    v_order.data -> 'campaignStatuses' ->> (
      lower(btrim(coalesce(v_item ->> 'artist', ''))) || '::' ||
      lower(btrim(coalesce(v_item ->> 'campaign', v_order.data ->> 'campaign', '')))
    ),
    v_order.data ->> 'orderStatus',
    ''
  );
  v_is_unpaid := v_item_order_status in ('order_created', 'pending_payment');
  v_refund_eligible := v_item_order_status in ('payment_verifying', 'paid_verifying');
  v_credit_amount := case
    when v_is_unpaid then v_wallet_allocated
    when v_refund_eligible then 0
    else v_item_amount
  end;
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
    'itemAmount', v_item_amount,
    'refundAmount', greatest(v_item_amount - v_wallet_allocated, 0),
    'restoredWalletAmount', v_wallet_allocated,
    'refundEligibleAtCancellation', v_refund_eligible,
    'resolutionStatus', case
      when v_is_unpaid then 'cancelled_unpaid'
      when v_refund_eligible then 'awaiting_choice'
      else 'wallet_credited'
    end,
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
    v_data := v_data || jsonb_build_object(
      'orderStatus', 'cancelled',
      'cancellationReason', '所有品項均已取消。',
      'cancelledAt', v_cancelled_at,
      'cancelledBy', v_email
    );
  end if;

  if v_credit_amount > 0 then
    insert into public.wallet_transactions (owner_email, order_id, amount, transaction_type, description)
    values (
      lower(v_order.owner_email), p_order_id, v_credit_amount, v_transaction_type,
      case when v_is_unpaid then '取消未付款品項，退回已折抵購物金' else v_description end
    );
  end if;

  update public.orders
     set data = v_data,
         updated_at = v_cancelled_at
   where id = p_order_id;

  return jsonb_build_object(
    'order_data', v_data,
    'wallet_credit_amount', v_credit_amount,
    'awaiting_choice', v_refund_eligible,
    'already_processed', false
  );
end;
$$;

create or replace function public.choose_cancelled_item_resolution(
  p_order_id text,
  p_request_id uuid,
  p_resolution text
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_order public.orders%rowtype;
  v_entry jsonb;
  v_new_items jsonb;
  v_amount integer;
  v_refund_amount integer;
  v_restored_wallet integer;
  v_status text;
  v_transaction_type text;
begin
  if auth.uid() is null or v_email = '' then raise exception '請先登入會員'; end if;
  if p_resolution not in ('store_credit', 'refund_contact') then raise exception '處理方式無效'; end if;

  select * into v_order from public.orders
   where id = p_order_id and lower(owner_email) = v_email for update;
  if not found then raise exception '找不到此會員訂單'; end if;

  select item.value into v_entry
    from jsonb_array_elements(coalesce(v_order.data -> 'cancelledItems', '[]'::jsonb)) as item(value)
   where item.value ->> 'requestId' = p_request_id::text;
  if v_entry is null or v_entry ->> 'resolutionStatus' <> 'awaiting_choice' then
    raise exception '此取消品項已完成選擇或不存在';
  end if;
  if coalesce((v_entry ->> 'refundEligibleAtCancellation')::boolean, false) is not true then
    raise exception '此品項取消時不符合退款選擇資格';
  end if;

  v_amount := greatest(coalesce(nullif(v_entry ->> 'itemAmount', '')::integer, 0), 0);
  v_refund_amount := greatest(coalesce(nullif(v_entry ->> 'refundAmount', '')::integer, 0), 0);
  v_restored_wallet := greatest(coalesce(nullif(v_entry ->> 'restoredWalletAmount', '')::integer, 0), 0);
  if p_resolution = 'store_credit' then
    v_status := 'wallet_credited';
    v_transaction_type := 'item_cancellation_credit:' || p_request_id::text;
    insert into public.wallet_transactions (owner_email, order_id, amount, transaction_type, description)
    values (v_email, p_order_id, v_amount, v_transaction_type, '取消品項轉入購物金')
    on conflict (order_id, transaction_type) do nothing;
  else
    v_status := 'refund_contact_requested';
    if v_restored_wallet > 0 then
      v_transaction_type := 'item_refund_wallet_restore:' || p_request_id::text;
      insert into public.wallet_transactions (owner_email, order_id, amount, transaction_type, description)
      values (v_email, p_order_id, v_restored_wallet, v_transaction_type, '取消品項退款時返還原折抵購物金')
      on conflict (order_id, transaction_type) do nothing;
    end if;
  end if;

  select coalesce(jsonb_agg(
    case when item.value ->> 'requestId' = p_request_id::text then
      item.value || jsonb_build_object(
        'resolutionStatus', v_status,
        'walletCreditAmount', case when p_resolution = 'store_credit' then v_amount else 0 end,
        'resolvedAt', now(),
        'resolution', p_resolution
      )
    else item.value end order by item.ordinality
  ), '[]'::jsonb)
    into v_new_items
    from jsonb_array_elements(coalesce(v_order.data -> 'cancelledItems', '[]'::jsonb)) with ordinality as item(value, ordinality);

  update public.orders
     set data = v_order.data || jsonb_build_object('cancelledItems', v_new_items),
         updated_at = now()
   where id = p_order_id;
  return jsonb_build_object(
    'status', v_status,
    'wallet_credit_amount', case when p_resolution = 'store_credit' then v_amount else 0 end,
    'refund_amount', case when p_resolution = 'refund_contact' then v_refund_amount else 0 end
  );
end;
$$;

create or replace function public.admin_mark_cancelled_item_refund_completed(
  p_order_id text,
  p_request_id uuid,
  p_refund_amount integer
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_order public.orders%rowtype;
  v_entry jsonb;
  v_new_items jsonb;
begin
  if auth.uid() is null or v_email not in ('asd0578236@gmail.com', 'nt860806@gmail.com') then
    raise exception '僅限管理員標記退款完成';
  end if;
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception '找不到此訂單'; end if;

  select item.value into v_entry
    from jsonb_array_elements(coalesce(v_order.data -> 'cancelledItems', '[]'::jsonb)) as item(value)
   where item.value ->> 'requestId' = p_request_id::text;
  if v_entry is null or v_entry ->> 'resolutionStatus' <> 'refund_contact_requested' then
    raise exception '此取消品項尚未選擇退款或已完成處理';
  end if;
  if p_refund_amount is null or p_refund_amount <> greatest(coalesce(nullif(v_entry ->> 'refundAmount', '')::integer, 0), 0) then
    raise exception '退款金額與會員選擇時記錄的金額不符';
  end if;

  select coalesce(jsonb_agg(
    case when item.value ->> 'requestId' = p_request_id::text then
      item.value || jsonb_build_object('resolutionStatus', 'refund_completed', 'refundCompletedAt', now(), 'refundCompletedBy', v_email)
    else item.value end order by item.ordinality
  ), '[]'::jsonb)
    into v_new_items
    from jsonb_array_elements(coalesce(v_order.data -> 'cancelledItems', '[]'::jsonb)) with ordinality as item(value, ordinality);

  update public.orders
     set data = v_order.data || jsonb_build_object('cancelledItems', v_new_items),
         updated_at = now()
   where id = p_order_id;
  return jsonb_build_object('status', 'refund_completed', 'refund_amount', p_refund_amount);
end;
$$;

revoke all on function public.admin_cancel_order_item_to_wallet(text, integer, jsonb, uuid) from public, anon;
revoke all on function public.choose_cancelled_item_resolution(text, uuid, text) from public, anon;
revoke all on function public.admin_mark_cancelled_item_refund_completed(text, uuid, integer) from public, anon;
grant execute on function public.admin_cancel_order_item_to_wallet(text, integer, jsonb, uuid) to authenticated;
grant execute on function public.choose_cancelled_item_resolution(text, uuid, text) to authenticated;
grant execute on function public.admin_mark_cancelled_item_refund_completed(text, uuid, integer) to authenticated;
