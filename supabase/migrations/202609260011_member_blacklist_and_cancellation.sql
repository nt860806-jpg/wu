create table if not exists public.member_access_status (
  user_id uuid primary key references auth.users(id) on delete cascade,
  status text not null default 'active' check (status in ('active', 'blacklisted', 'cancelled')),
  updated_at timestamptz not null default now()
);

alter table public.member_access_status enable row level security;
revoke all on public.member_access_status from public, anon, authenticated;

drop function if exists public.list_member_profiles();
create function public.list_member_profiles()
returns table (
  user_id uuid,
  email text,
  full_name text,
  phone text,
  social_nickname text,
  created_at timestamptz,
  membership_status text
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
  select
    users.id,
    users.email::text,
    coalesce(users.raw_user_meta_data ->> 'full_name', ''),
    coalesce(users.raw_user_meta_data ->> 'phone', ''),
    coalesce(member_names.nickname, users.raw_user_meta_data ->> 'social_nickname', ''),
    users.created_at,
    coalesce(access.status, 'active')
  from auth.users as users
  left join public.member_social_nicknames as member_names on member_names.user_id = users.id
  left join public.member_access_status as access on access.user_id = users.id
  where users.email is not null
  order by users.created_at desc;
end;
$$;

drop function if exists public.update_member_profile(uuid, text, text, text);
drop function if exists public.update_member_profile(uuid, text, text);
create function public.update_member_profile(
  p_user_id uuid,
  p_full_name text,
  p_phone text
)
returns void
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  clean_name text := btrim(coalesce(p_full_name, ''));
  clean_phone text := btrim(coalesce(p_phone, ''));
begin
  if lower(coalesce(auth.jwt() ->> 'email', '')) not in ('asd0578236@gmail.com', 'nt860806@gmail.com') then
    raise exception '僅限團長修改會員資料';
  end if;
  if clean_name = '' or clean_phone = '' then
    raise exception '姓名和手機號碼都必須填寫';
  end if;

  update auth.users as users
  set raw_user_meta_data = coalesce(users.raw_user_meta_data, '{}'::jsonb) || jsonb_build_object(
        'full_name', clean_name,
        'phone', clean_phone
      ),
      updated_at = now()
  where users.id = p_user_id;

  if not found then
    raise exception '找不到此會員';
  end if;
end;
$$;

create or replace function public.set_member_access_status(p_user_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  target_email text;
begin
  if lower(coalesce(auth.jwt() ->> 'email', '')) not in ('asd0578236@gmail.com', 'nt860806@gmail.com') then
    raise exception '僅限團長調整會員狀態';
  end if;
  if p_status not in ('active', 'blacklisted', 'cancelled') then
    raise exception '會員狀態無效';
  end if;

  select lower(users.email::text) into target_email
  from auth.users as users
  where users.id = p_user_id;
  if target_email is null then
    raise exception '找不到此會員';
  end if;
  if target_email in ('asd0578236@gmail.com', 'nt860806@gmail.com') then
    raise exception '不可更改團長帳號狀態';
  end if;

  insert into public.member_access_status(user_id, status, updated_at)
  values (p_user_id, p_status, now())
  on conflict (user_id) do update
    set status = excluded.status, updated_at = now();
end;
$$;

create or replace function public.block_orders_for_restricted_members()
returns trigger
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  session_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  member_status text;
begin
  if session_email = '' or session_email in ('asd0578236@gmail.com', 'nt860806@gmail.com')
     or lower(coalesce(new.owner_email, '')) <> session_email then
    return new;
  end if;

  select access.status into member_status
  from public.member_access_status as access
  join auth.users as users on users.id = access.user_id
  where lower(users.email::text) = session_email;

  if member_status = 'blacklisted' then
    raise exception '此會員目前無法下單，請聯絡團長';
  elsif member_status = 'cancelled' then
    raise exception '此會員資格已取消，請聯絡團長';
  end if;
  return new;
end;
$$;

drop trigger if exists block_orders_for_restricted_members on public.orders;
create trigger block_orders_for_restricted_members
before insert on public.orders
for each row execute function public.block_orders_for_restricted_members();

revoke all on function public.list_member_profiles() from public, anon;
revoke all on function public.update_member_profile(uuid, text, text) from public, anon;
revoke all on function public.set_member_access_status(uuid, text) from public, anon;
revoke all on function public.block_orders_for_restricted_members() from public, anon, authenticated;
grant execute on function public.list_member_profiles() to authenticated;
grant execute on function public.update_member_profile(uuid, text, text) to authenticated;
grant execute on function public.set_member_access_status(uuid, text) to authenticated;
