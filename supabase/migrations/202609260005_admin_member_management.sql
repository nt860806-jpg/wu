create or replace function public.list_member_profiles()
returns table (
  user_id uuid,
  email text,
  full_name text,
  phone text,
  social_nickname text,
  created_at timestamptz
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
    users.created_at
  from auth.users as users
  left join public.member_social_nicknames as member_names on member_names.user_id = users.id
  where users.email is not null
  order by users.created_at desc;
end;
$$;

create or replace function public.update_member_profile(
  p_user_id uuid,
  p_full_name text,
  p_phone text,
  p_social_nickname text
)
returns void
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  clean_name text := btrim(coalesce(p_full_name, ''));
  clean_phone text := btrim(coalesce(p_phone, ''));
  clean_nickname text := btrim(coalesce(p_social_nickname, ''));
begin
  if lower(coalesce(auth.jwt() ->> 'email', '')) not in ('asd0578236@gmail.com', 'nt860806@gmail.com') then
    raise exception '僅限團長修改會員資料';
  end if;
  if clean_name = '' or clean_phone = '' or clean_nickname = '' then
    raise exception '姓名、手機號碼和社群暱稱都必須填寫';
  end if;

  update auth.users as users
  set raw_user_meta_data = coalesce(users.raw_user_meta_data, '{}'::jsonb) || jsonb_build_object(
        'full_name', clean_name,
        'phone', clean_phone,
        'social_nickname', clean_nickname
      ),
      updated_at = now()
  where users.id = p_user_id;

  if not found then
    raise exception '找不到此會員';
  end if;
end;
$$;

revoke all on function public.list_member_profiles() from public, anon;
revoke all on function public.update_member_profile(uuid, text, text, text) from public, anon;
grant execute on function public.list_member_profiles() to authenticated;
grant execute on function public.update_member_profile(uuid, text, text, text) to authenticated;
