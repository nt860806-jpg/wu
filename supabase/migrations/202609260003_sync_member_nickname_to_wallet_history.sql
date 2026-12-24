create or replace function public.sync_member_social_nickname_after_update()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  requested_nickname text := btrim(coalesce(new.raw_user_meta_data ->> 'social_nickname', ''));
begin
  if (new.raw_user_meta_data ->> 'social_nickname') is distinct from (old.raw_user_meta_data ->> 'social_nickname') then
    if requested_nickname = '' then
      raise exception '社群暱稱不可空白';
    end if;

    update public.member_social_nicknames
    set nickname = requested_nickname,
        nickname_key = lower(requested_nickname)
    where user_id = new.id;

    if not found then
      insert into public.member_social_nicknames (user_id, nickname, nickname_key)
      values (new.id, requested_nickname, lower(requested_nickname));
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.sync_member_social_nickname_after_update() from public, anon, authenticated;
drop trigger if exists sync_member_social_nickname_after_update on auth.users;
create trigger sync_member_social_nickname_after_update
after update of raw_user_meta_data on auth.users
for each row execute function public.sync_member_social_nickname_after_update();

create or replace function public.get_member_social_nicknames()
returns table(member_email text, social_nickname text)
language plpgsql
stable
security definer
set search_path = public, auth, pg_temp
as $$
begin
  if lower(coalesce(auth.jwt() ->> 'email', '')) not in ('asd0578236@gmail.com', 'nt860806@gmail.com') then
    raise exception '僅限管理員查看會員暱稱';
  end if;

  return query
  select users.email::text, member_names.nickname
  from auth.users as users
  join public.member_social_nicknames as member_names on member_names.user_id = users.id
  where users.email is not null;
end;
$$;

revoke all on function public.get_member_social_nicknames() from public, anon;
grant execute on function public.get_member_social_nicknames() to authenticated;
