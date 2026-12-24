create table if not exists public.member_phone_numbers (
  user_id uuid primary key references auth.users(id) on delete cascade,
  phone_key text not null unique,
  updated_at timestamptz not null default now()
);

alter table public.member_phone_numbers enable row level security;
revoke all on public.member_phone_numbers from public, anon, authenticated;

insert into public.member_phone_numbers(user_id, phone_key, updated_at)
select ranked.id, ranked.phone_key, now()
from (
  select users.id,
    regexp_replace(coalesce(users.raw_user_meta_data ->> 'phone', ''), '[^0-9]', '', 'g') as phone_key,
    row_number() over (
      partition by regexp_replace(coalesce(users.raw_user_meta_data ->> 'phone', ''), '[^0-9]', '', 'g')
      order by users.created_at, users.id
    ) as phone_rank
  from auth.users as users
  where regexp_replace(coalesce(users.raw_user_meta_data ->> 'phone', ''), '[^0-9]', '', 'g') <> ''
) as ranked
where ranked.phone_rank = 1
on conflict do nothing;

create or replace function public.reserve_member_phone_number()
returns trigger
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  phone_key_value text := regexp_replace(coalesce(new.raw_user_meta_data ->> 'phone', ''), '[^0-9]', '', 'g');
  old_phone_key text := '';
begin
  if tg_op = 'UPDATE' then
    old_phone_key := regexp_replace(coalesce(old.raw_user_meta_data ->> 'phone', ''), '[^0-9]', '', 'g');
    if old_phone_key = phone_key_value then
      return new;
    end if;
  end if;

  if phone_key_value = '' then
    if tg_op = 'UPDATE' then
      delete from public.member_phone_numbers where user_id = new.id;
    end if;
    return new;
  end if;

  if exists (
    select 1 from auth.users as users
    where users.id <> new.id
      and regexp_replace(coalesce(users.raw_user_meta_data ->> 'phone', ''), '[^0-9]', '', 'g') = phone_key_value
  ) then
    raise exception '此手機號碼已註冊會員';
  end if;

  insert into public.member_phone_numbers(user_id, phone_key, updated_at)
  values (new.id, phone_key_value, now())
  on conflict (user_id) do update
    set phone_key = excluded.phone_key, updated_at = now();
  return new;
end;
$$;

revoke all on function public.reserve_member_phone_number() from public, anon, authenticated;
drop trigger if exists reserve_member_phone_after_signup on auth.users;
create trigger reserve_member_phone_after_signup
after insert on auth.users
for each row execute function public.reserve_member_phone_number();
drop trigger if exists sync_member_phone_on_metadata_update on auth.users;
create trigger sync_member_phone_on_metadata_update
after update of raw_user_meta_data on auth.users
for each row execute function public.reserve_member_phone_number();

create or replace function public.is_member_phone_available(p_phone text)
returns boolean
language sql
stable
security definer
set search_path = public, auth, pg_temp
as $$
  select regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g') <> ''
    and not exists (
      select 1 from auth.users as users
      where regexp_replace(coalesce(users.raw_user_meta_data ->> 'phone', ''), '[^0-9]', '', 'g')
        = regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g')
    );
$$;

revoke all on function public.is_member_phone_available(text) from public;
grant execute on function public.is_member_phone_available(text) to anon, authenticated;

drop function if exists public.list_member_profiles();
create function public.list_member_profiles()
returns table (
  user_id uuid,
  email text,
  full_name text,
  phone text,
  social_nickname text,
  created_at timestamptz,
  membership_status text,
  cumulative_spend bigint
)
language plpgsql
stable
security definer
set search_path = public, auth, pg_temp
as $$
begin
  if lower(coalesce(auth.jwt() ->> 'email', '')) not in ('asd0578236@gmail.com', 'nt860806@gmail.com') then
    raise exception '僅限團長查看會員資料';
  end if;

  return query
  select users.id,
    users.email::text,
    coalesce(users.raw_user_meta_data ->> 'full_name', ''),
    coalesce(users.raw_user_meta_data ->> 'phone', ''),
    coalesce(member_names.nickname, users.raw_user_meta_data ->> 'social_nickname', ''),
    users.created_at,
    coalesce(access.status, 'active'),
    coalesce(spending.amount, 0)::bigint
  from auth.users as users
  left join public.member_social_nicknames as member_names on member_names.user_id = users.id
  left join public.member_access_status as access on access.user_id = users.id
  left join lateral (
    select coalesce(sum(
      coalesce(
        nullif(order_row.data ->> 'subtotal', '')::numeric,
        coalesce(nullif(order_row.data ->> 'totalAmount', '')::numeric, 0)
          + coalesce(nullif(order_row.data ->> 'walletCreditApplied', '')::numeric, 0)
      )
    ), 0) as amount
    from public.orders as order_row
    where lower(order_row.owner_email) = lower(users.email::text)
      and coalesce(order_row.cancellation_status, 'none') = 'none'
      and coalesce(order_row.data ->> 'orderStatus', '') <> 'cancelled'
      and coalesce(order_row.data ->> 'cancellationStatus', 'none') = 'none'
  ) as spending on true
  where users.email is not null
  order by users.created_at desc;
end;
$$;

revoke all on function public.list_member_profiles() from public, anon;
grant execute on function public.list_member_profiles() to authenticated;

