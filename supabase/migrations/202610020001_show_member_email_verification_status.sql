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
  email_verified boolean,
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
    users.email_confirmed_at is not null,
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
