alter table public.wallet_transactions
  drop constraint if exists wallet_transactions_transaction_type_check;

alter table public.wallet_transactions
  add constraint wallet_transactions_transaction_type_check
  check (transaction_type in (
    'cancellation_credit',
    'purchase_redemption',
    'refund_wallet_restore',
    'admin_top_up'
  ));

create or replace function public.admin_credit_wallet(
  p_request_id uuid,
  p_user_id uuid,
  p_amount integer,
  p_note text
)
returns uuid
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  target_email text;
  clean_note text := btrim(coalesce(p_note, ''));
  expected_description text;
  prior_transaction public.wallet_transactions%rowtype;
begin
  if lower(coalesce(auth.jwt() ->> 'email', '')) not in ('asd0578236@gmail.com', 'nt860806@gmail.com') then
    raise exception '僅限團長執行購物金儲值';
  end if;
  if p_request_id is null then
    raise exception '缺少儲值請求識別碼';
  end if;
  if p_amount is null or p_amount < 1 or p_amount > 1000000 then
    raise exception '儲值金額須為 1 至 1,000,000 的整數';
  end if;
  if clean_note = '' or length(clean_note) > 100 then
    raise exception '請填寫 1 至 100 字的儲值原因';
  end if;

  select lower(users.email::text)
  into target_email
  from auth.users as users
  where users.id = p_user_id
    and users.email is not null;

  if target_email is null then
    raise exception '找不到此會員';
  end if;

  expected_description := '管理員儲值：' || clean_note;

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
    p_amount,
    'admin_top_up',
    expected_description
  )
  on conflict (id) do nothing;

  if not found then
    select * into prior_transaction
    from public.wallet_transactions
    where id = p_request_id;

    if prior_transaction.id is null
      or prior_transaction.owner_email <> target_email
      or prior_transaction.amount <> p_amount
      or prior_transaction.transaction_type <> 'admin_top_up'
      or prior_transaction.description <> expected_description then
      raise exception '此儲值請求識別碼已被其他紀錄使用';
    end if;
  end if;

  return p_request_id;
end;
$$;

revoke all on function public.admin_credit_wallet(uuid, uuid, integer, text) from public, anon;
grant execute on function public.admin_credit_wallet(uuid, uuid, integer, text) to authenticated;
