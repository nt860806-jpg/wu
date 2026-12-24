-- A new order must always begin at the first campaign step, regardless of
-- payment method or an existing batch's logistics status.
create or replace function public.keep_new_orders_on_first_status_step()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.data := jsonb_set(coalesce(new.data, '{}'::jsonb), '{orderStatus}', '"order_created"'::jsonb, true);
  new.data := jsonb_set(new.data, '{campaignStatuses}', '{}'::jsonb, true);
  return new;
end;
$$;

drop trigger if exists orders_start_at_first_status_step on public.orders;
create trigger orders_start_at_first_status_step
before insert on public.orders
for each row execute function public.keep_new_orders_on_first_status_step();

-- Submitting the bank transfer code records the payment details only. It must
-- not advance the campaign workflow; status changes are made from the admin's
-- target-status controls.
create or replace function public.submit_order_bank_code(p_order_id text, p_bank_last_five text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_data jsonb;
begin
  if auth.uid() is null or v_email = '' or p_bank_last_five !~ '^[0-9]{4,5}$' then
    raise exception '請登入會員並輸入有效的匯款末五碼';
  end if;

  update public.orders
  set data = data || jsonb_build_object('bankLastFive', p_bank_last_five, 'paymentStatus', 'verifying'),
      updated_at = now()
  where id = p_order_id
    and lower(owner_email) = v_email
    and cancellation_status = 'none'
  returning data into v_data;
  if not found then
    raise exception '找不到可更新的會員訂單';
  end if;
  return v_data;
end;
$$;
