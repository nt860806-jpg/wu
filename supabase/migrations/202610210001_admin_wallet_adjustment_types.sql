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
  );

create or replace function public.admin_adjust_wallet(
  p_request_id uuid,
  p_user_id uuid,
  p_amount integer,
  p_note text,
  p_operation_type text
)
returns uuid
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  target_email text;
  clean_note text := btrim(coalesce(p_note, ''));
  transaction_type_value text;
  operation_label text;
  signed_amount integer;
  expected_description text;
  current_balance bigint;
  prior_transaction public.wallet_transactions%rowtype;
begin
  if lower(coalesce(auth.jwt() ->> 'email', '')) not in ('asd0578236@gmail.com', 'nt860806@gmail.com') then
    raise exception '僅限團長執行購物金異動';
  end if;
  if p_request_id is null then
    raise exception '缺少異動請求識別碼';
  end if;
  if p_amount is null or p_amount < 1 or p_amount > 1000000 then
    raise exception '異動金額須為 1 至 1,000,000 的整數';
  end if;
  if clean_note = '' or length(clean_note) > 100 then
    raise exception '請填寫 1 至 100 字的異動原因';
  end if;

  case p_operation_type
    when 'top_up' then
      transaction_type_value := 'admin_top_up';
      operation_label := '管理員儲值';
      signed_amount := p_amount;
    when 'refund' then
      transaction_type_value := 'admin_wallet_refund';
      operation_label := '購物金退款';
      signed_amount := -p_amount;
    when 'manual_add' then
      transaction_type_value := 'admin_manual_add';
      operation_label := '人工增加';
      signed_amount := p_amount;
    when 'manual_deduct' then
      transaction_type_value := 'admin_manual_deduct';
      operation_label := '人工扣除';
      signed_amount := -p_amount;
    else
      raise exception '無效的購物金異動類型';
  end case;

  select * into prior_transaction
  from public.wallet_transactions
  where id = p_request_id;

  select lower(users.email::text)
  into target_email
  from auth.users as users
  where users.id = p_user_id
    and users.email is not null
  for update;

  if target_email is null then
    raise exception '找不到此會員';
  end if;

  expected_description := operation_label || '：' || clean_note;

  if prior_transaction.id is not null then
    if prior_transaction.owner_email <> target_email
      or prior_transaction.amount <> signed_amount
      or prior_transaction.transaction_type <> transaction_type_value
      or prior_transaction.description <> expected_description then
      raise exception '此異動請求識別碼已被其他紀錄使用';
    end if;
    return p_request_id;
  end if;

  if p_operation_type in ('refund', 'manual_deduct') then
    select coalesce(sum(amount), 0)
    into current_balance
    from public.wallet_transactions
    where lower(owner_email) = target_email;

    if p_amount > greatest(current_balance, 0) then
      if p_operation_type = 'refund' then
        raise exception '退款金額超過可退款餘額 NT$ %', greatest(current_balance, 0);
      else
        raise exception '扣除金額超過目前購物金餘額 NT$ %', greatest(current_balance, 0);
      end if;
    end if;
  end if;

  insert into public.wallet_transactions (
    id,
    owner_email,
    order_id,
    amount,
    transaction_type,
    description
  ) values (
    p_request_id,
    target_email,
    null,
    signed_amount,
    transaction_type_value,
    expected_description
  );

  return p_request_id;
end;
$$;

revoke all on function public.admin_adjust_wallet(uuid, uuid, integer, text, text) from public, anon;
grant execute on function public.admin_adjust_wallet(uuid, uuid, integer, text, text) to authenticated;
