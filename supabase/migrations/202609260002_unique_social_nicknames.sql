create table if not exists public.member_social_nicknames (
  user_id uuid primary key references auth.users (id) on delete cascade,
  nickname text not null,
  nickname_key text not null unique,
  created_at timestamptz not null default now()
);

alter table public.member_social_nicknames enable row level security;
revoke all on public.member_social_nicknames from anon, authenticated;

create or replace function public.reserve_member_social_nickname()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  requested_nickname text := btrim(coalesce(new.raw_user_meta_data ->> 'social_nickname', ''));
begin
  if requested_nickname <> '' then
    insert into public.member_social_nicknames (user_id, nickname, nickname_key)
    values (new.id, requested_nickname, lower(requested_nickname));
  end if;
  return new;
end;
$$;

revoke all on function public.reserve_member_social_nickname() from public, anon, authenticated;

drop trigger if exists reserve_member_social_nickname_after_signup on auth.users;
create trigger reserve_member_social_nickname_after_signup
after insert on auth.users
for each row execute function public.reserve_member_social_nickname();

-- Reserve the names already in use before accepting future registrations.
-- If historical records already share a name, keep the earliest registration.
insert into public.member_social_nicknames (user_id, nickname, nickname_key, created_at)
select ranked.id, ranked.nickname, lower(ranked.nickname), ranked.created_at
from (
  select
    id,
    btrim(raw_user_meta_data ->> 'social_nickname') as nickname,
    created_at,
    row_number() over (
      partition by lower(btrim(raw_user_meta_data ->> 'social_nickname'))
      order by created_at, id
    ) as nickname_rank
  from auth.users
  where nullif(btrim(raw_user_meta_data ->> 'social_nickname'), '') is not null
) as ranked
where ranked.nickname_rank = 1
on conflict do nothing;

create or replace function public.is_social_nickname_available(p_nickname text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select nullif(btrim(coalesce(p_nickname, '')), '') is not null
    and not exists (
      select 1
      from public.member_social_nicknames
      where nickname_key = lower(btrim(p_nickname))
    );
$$;

revoke all on function public.is_social_nickname_available(text) from public;
grant execute on function public.is_social_nickname_available(text) to anon, authenticated;
