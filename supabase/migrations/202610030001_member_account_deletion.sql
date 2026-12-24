create or replace function public.delete_member_account(p_user_id uuid)
returns text
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  target_email text;
begin
  if lower(coalesce(auth.jwt() ->> 'email', '')) not in ('asd0578236@gmail.com', 'nt860806@gmail.com') then
    raise exception '僅限團長刪除會員帳號';
  end if;

  select lower(users.email::text)
  into target_email
  from auth.users as users
  where users.id = p_user_id;

  if target_email is null then
    raise exception '找不到此會員';
  end if;
  if target_email in ('asd0578236@gmail.com', 'nt860806@gmail.com') then
    raise exception '不可刪除團長帳號';
  end if;

  delete from auth.users as users
  where users.id = p_user_id;

  return target_email;
end;
$$;

revoke all on function public.delete_member_account(uuid) from public, anon;
grant execute on function public.delete_member_account(uuid) to authenticated;
