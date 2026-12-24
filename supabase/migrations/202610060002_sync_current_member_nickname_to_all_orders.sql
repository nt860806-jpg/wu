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

    update public.orders
    set data = jsonb_set(data, '{socialNickname}', to_jsonb(requested_nickname), true),
        updated_at = now()
    where lower(owner_email) = lower(new.email::text)
      and data ->> 'socialNickname' is distinct from requested_nickname;
  end if;
  return new;
end;
$$;

revoke all on function public.sync_member_social_nickname_after_update() from public, anon, authenticated;

drop trigger if exists sync_member_social_nickname_after_update on auth.users;
create trigger sync_member_social_nickname_after_update
after update of raw_user_meta_data on auth.users
for each row execute function public.sync_member_social_nickname_after_update();

-- Update historical order snapshots to the member's current nickname.
update public.orders as orders
set data = jsonb_set(orders.data, '{socialNickname}', to_jsonb(member_names.nickname), true),
    updated_at = now()
from auth.users as users
join public.member_social_nicknames as member_names on member_names.user_id = users.id
where lower(orders.owner_email) = lower(users.email::text)
  and orders.data ->> 'socialNickname' is distinct from member_names.nickname;
