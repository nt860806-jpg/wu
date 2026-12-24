alter table public.raffles
  drop constraint if exists raffles_status_check;

alter table public.raffles
  add constraint raffles_status_check check (status in ('draft', 'review', 'drawn'));

alter table public.raffles
  add column if not exists disqualified_user_ids uuid[] not null default '{}';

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

  select * into raffle from public.raffles where id = p_raffle_id for update;
  if not found then raise exception '找不到這個抽獎活動'; end if;
  if raffle.status <> 'draft' then raise exception '此活動已抽獎或發布'; end if;

  for prize_row in select value from jsonb_array_elements(raffle.prizes) as prizes(value) loop
    prize_name := btrim(coalesce(prize_row ->> 'name', ''));
    prize_quantity := (prize_row ->> 'quantity')::integer;
    if prize_name = '' or prize_quantity < 1 or prize_quantity > 1000 then raise exception '獎品名稱或名額設定不正確'; end if;
    required_slots := required_slots + prize_quantity;
  end loop;

  select array_agg(active_members.user_id order by random()) into shuffled_member_ids
  from (
    select distinct candidate.user_id
    from unnest(raffle.eligible_user_ids) as candidate(user_id)
    join auth.users as users on users.id = candidate.user_id
    left join public.member_access_status as access on access.user_id = candidate.user_id
    left join lateral (
      select coalesce(sum(coalesce(nullif(order_row.data ->> 'subtotal', '')::numeric,
        coalesce(nullif(order_row.data ->> 'totalAmount', '')::numeric, 0)
        + coalesce(nullif(order_row.data ->> 'walletCreditApplied', '')::numeric, 0))), 0) as amount
      from public.orders as order_row
      where lower(order_row.owner_email) = lower(users.email::text)
        and coalesce(order_row.cancellation_status, 'none') = 'none'
        and coalesce(order_row.data ->> 'orderStatus', '') <> 'cancelled'
        and coalesce(order_row.data ->> 'cancellationStatus', 'none') = 'none'
    ) as spending on true
    where coalesce(access.status, 'active') = 'active'
      and lower(coalesce(users.email, '')) not in ('asd0578236@gmail.com', 'nt860806@gmail.com')
      and (not raffle.require_purchase or (spending.amount > 0 and spending.amount >= coalesce(raffle.minimum_spend, 0)))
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
        'prize_name', prize_name, 'member_id', member_row.id, 'member_name', member_row.full_name,
        'member_email', member_row.email, 'social_nickname', member_row.social_nickname
      ));
    end loop;
  end loop;

  update public.raffles set winners = winner_rows, status = 'review', drawn_at = draw_time where id = raffle.id;
  return jsonb_build_object('winners', winner_rows, 'drawn_at', draw_time);
end;
$$;

create or replace function public.redraw_member_raffle_winner(p_raffle_id uuid, p_winner_index integer)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  raffle public.raffles%rowtype;
  old_winner jsonb;
  replacement jsonb;
  replacement_user_id uuid;
  already_won uuid[];
begin
  if lower(coalesce(auth.jwt() ->> 'email', '')) not in ('asd0578236@gmail.com', 'nt860806@gmail.com') then
    raise exception '僅限團長執行重抽';
  end if;
  select * into raffle from public.raffles where id = p_raffle_id for update;
  if not found or raffle.status <> 'review' then raise exception '只有待審核的抽獎可以重抽'; end if;
  if p_winner_index < 0 or p_winner_index >= jsonb_array_length(raffle.winners) then raise exception '找不到這個中獎名額'; end if;

  old_winner := raffle.winners -> p_winner_index;
  select coalesce(array_agg((winner.value ->> 'member_id')::uuid), '{}') into already_won
  from jsonb_array_elements(raffle.winners) with ordinality as winner(value, position)
  where winner.position - 1 <> p_winner_index;

  select users.id into replacement_user_id
  from unnest(raffle.eligible_user_ids) as candidate(user_id)
  join auth.users as users on users.id = candidate.user_id
  left join public.member_access_status as access on access.user_id = users.id
  left join lateral (
    select coalesce(sum(coalesce(nullif(order_row.data ->> 'subtotal', '')::numeric,
      coalesce(nullif(order_row.data ->> 'totalAmount', '')::numeric, 0)
      + coalesce(nullif(order_row.data ->> 'walletCreditApplied', '')::numeric, 0))), 0) as amount
    from public.orders as order_row
    where lower(order_row.owner_email) = lower(users.email::text)
      and coalesce(order_row.cancellation_status, 'none') = 'none'
      and coalesce(order_row.data ->> 'orderStatus', '') <> 'cancelled'
      and coalesce(order_row.data ->> 'cancellationStatus', 'none') = 'none'
  ) as spending on true
  where coalesce(access.status, 'active') = 'active'
    and lower(coalesce(users.email, '')) not in ('asd0578236@gmail.com', 'nt860806@gmail.com')
    and users.id <> (old_winner ->> 'member_id')::uuid
    and not (users.id = any(coalesce(already_won, '{}')))
    and not (users.id = any(coalesce(raffle.disqualified_user_ids, '{}')))
    and (not raffle.require_purchase or (spending.amount > 0 and spending.amount >= coalesce(raffle.minimum_spend, 0)))
  order by random()
  limit 1;

  if replacement_user_id is null then raise exception '目前沒有其他符合資格且尚未中獎的會員可遞補'; end if;

  select jsonb_build_object(
    'prize_name', old_winner ->> 'prize_name', 'member_id', users.id,
    'member_name', coalesce(users.raw_user_meta_data ->> 'full_name', users.email::text, ''),
    'member_email', users.email::text,
    'social_nickname', coalesce(member_names.nickname, users.raw_user_meta_data ->> 'social_nickname', '')
  ) into replacement
  from auth.users as users
  left join public.member_social_nicknames as member_names on member_names.user_id = users.id
  where users.id = replacement_user_id;

  update public.raffles
  set winners = jsonb_set(winners, array[p_winner_index::text], replacement),
      disqualified_user_ids = array_append(coalesce(disqualified_user_ids, '{}'), (old_winner ->> 'member_id')::uuid)
  where id = raffle.id
  returning * into raffle;
  return jsonb_build_object('winners', raffle.winners, 'disqualified_user_ids', raffle.disqualified_user_ids);
end;
$$;

create or replace function public.publish_member_raffle(p_raffle_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  raffle public.raffles%rowtype;
  publish_time timestamptz := now();
begin
  if lower(coalesce(auth.jwt() ->> 'email', '')) not in ('asd0578236@gmail.com', 'nt860806@gmail.com') then
    raise exception '僅限團長發布抽獎結果';
  end if;
  select * into raffle from public.raffles where id = p_raffle_id for update;
  if not found or raffle.status <> 'review' then raise exception '找不到待審核的抽獎結果'; end if;

  insert into public.raffle_winner_notifications (raffle_id, user_id, event_title, prize_name)
  select raffle.id, (winner.value ->> 'member_id')::uuid, raffle.title, winner.value ->> 'prize_name'
  from jsonb_array_elements(raffle.winners) as winner(value)
  on conflict (raffle_id, user_id) do nothing;

  update public.raffles set status = 'drawn' where id = raffle.id;
  return jsonb_build_object('status', 'drawn', 'published_at', publish_time);
end;
$$;

revoke all on function public.draw_member_raffle(uuid) from public, anon;
revoke all on function public.redraw_member_raffle_winner(uuid, integer) from public, anon;
revoke all on function public.publish_member_raffle(uuid) from public, anon;
grant execute on function public.draw_member_raffle(uuid) to authenticated;
grant execute on function public.redraw_member_raffle_winner(uuid, integer) to authenticated;
grant execute on function public.publish_member_raffle(uuid) to authenticated;
