create table if not exists public.raffles (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(btrim(title)) > 0),
  prizes jsonb not null check (jsonb_typeof(prizes) = 'array' and jsonb_array_length(prizes) > 0),
  eligible_user_ids uuid[] not null check (cardinality(eligible_user_ids) > 0),
  winners jsonb not null default '[]'::jsonb check (jsonb_typeof(winners) = 'array'),
  status text not null default 'draft' check (status in ('draft', 'drawn')),
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  drawn_at timestamptz
);

alter table public.raffles enable row level security;
revoke all on public.raffles from public, anon;
grant select, insert, update on public.raffles to authenticated;

drop policy if exists raffle_admin_read on public.raffles;
create policy raffle_admin_read on public.raffles
  for select to authenticated
  using (lower(coalesce(auth.jwt() ->> 'email', '')) in ('asd0578236@gmail.com', 'nt860806@gmail.com'));

drop policy if exists raffle_admin_create on public.raffles;
create policy raffle_admin_create on public.raffles
  for insert to authenticated
  with check (
    lower(coalesce(auth.jwt() ->> 'email', '')) in ('asd0578236@gmail.com', 'nt860806@gmail.com')
    and created_by = auth.uid()
    and status = 'draft'
  );

drop policy if exists raffle_admin_edit_draft on public.raffles;
create policy raffle_admin_edit_draft on public.raffles
  for update to authenticated
  using (
    lower(coalesce(auth.jwt() ->> 'email', '')) in ('asd0578236@gmail.com', 'nt860806@gmail.com')
    and status = 'draft'
  )
  with check (
    lower(coalesce(auth.jwt() ->> 'email', '')) in ('asd0578236@gmail.com', 'nt860806@gmail.com')
    and status = 'draft'
  );

create or replace function public.draw_member_raffle(p_raffle_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  raffle public.raffles%rowtype;
  shuffled_member_ids uuid[];
  winner_rows jsonb := '[]'::jsonb;
  prize_row jsonb;
  prize_name text;
  prize_quantity integer;
  required_slots integer := 0;
  member_index integer := 0;
  member_row record;
  draw_time timestamptz := now();
begin
  if lower(coalesce(auth.jwt() ->> 'email', '')) not in ('asd0578236@gmail.com', 'nt860806@gmail.com') then
    raise exception '僅限團長執行抽獎';
  end if;

  select * into raffle
  from public.raffles
  where id = p_raffle_id
  for update;

  if not found then
    raise exception '找不到這個抽獎活動';
  end if;
  if raffle.status <> 'draft' then
    raise exception '此活動已開獎，不能再次抽取';
  end if;

  for prize_row in select value from jsonb_array_elements(raffle.prizes) as prizes(value) loop
    prize_name := btrim(coalesce(prize_row ->> 'name', ''));
    prize_quantity := (prize_row ->> 'quantity')::integer;
    if prize_name = '' or prize_quantity < 1 or prize_quantity > 1000 then
      raise exception '獎品名稱或名額設定不正確';
    end if;
    required_slots := required_slots + prize_quantity;
  end loop;

  select array_agg(active_members.user_id order by random()) into shuffled_member_ids
  from (
    select distinct candidate.user_id
    from unnest(raffle.eligible_user_ids) as candidate(user_id)
    join auth.users as users on users.id = candidate.user_id
    left join public.member_access_status as access on access.user_id = candidate.user_id
    where coalesce(access.status, 'active') = 'active'
      and lower(coalesce(users.email, '')) not in ('asd0578236@gmail.com', 'nt860806@gmail.com')
  ) as active_members;

  if coalesce(cardinality(shuffled_member_ids), 0) < required_slots then
    raise exception '符合資格的正常會員人數不足獎品名額，請調整後再開獎';
  end if;

  for prize_row in select value from jsonb_array_elements(raffle.prizes) as prizes(value) loop
    prize_name := btrim(prize_row ->> 'name');
    prize_quantity := (prize_row ->> 'quantity')::integer;
    for slot_index in 1..prize_quantity loop
      member_index := member_index + 1;
      select users.id,
             coalesce(users.raw_user_meta_data ->> 'full_name', users.email::text, '') as full_name,
             users.email::text as email,
             coalesce(member_names.nickname, users.raw_user_meta_data ->> 'social_nickname', '') as social_nickname
      into member_row
      from auth.users as users
      left join public.member_social_nicknames as member_names on member_names.user_id = users.id
      where users.id = shuffled_member_ids[member_index];

      winner_rows := winner_rows || jsonb_build_array(jsonb_build_object(
        'prize_name', prize_name,
        'member_id', member_row.id,
        'member_name', member_row.full_name,
        'member_email', member_row.email,
        'social_nickname', member_row.social_nickname
      ));
    end loop;
  end loop;

  update public.raffles
  set winners = winner_rows,
      status = 'drawn',
      drawn_at = draw_time
  where id = raffle.id;

  return jsonb_build_object('winners', winner_rows, 'drawn_at', draw_time);
end;
$$;

revoke all on function public.draw_member_raffle(uuid) from public, anon;
grant execute on function public.draw_member_raffle(uuid) to authenticated;
