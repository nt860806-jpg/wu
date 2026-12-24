alter table public.raffles
  drop constraint if exists raffles_status_check;

alter table public.raffles
  add constraint raffles_status_check check (status in ('draft', 'review', 'drawn', 'cancelled'));

create or replace function public.set_member_raffle_winner_qualification(
  p_raffle_id uuid,
  p_winner_index integer,
  p_qualified boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  raffle public.raffles%rowtype;
  updated_winner jsonb;
begin
  if lower(coalesce(auth.jwt() ->> 'email', '')) not in ('asd0578236@gmail.com', 'nt860806@gmail.com') then
    raise exception '僅限團長審核抽獎資格';
  end if;

  select * into raffle from public.raffles where id = p_raffle_id for update;
  if not found or raffle.status <> 'review' then raise exception '只有待審核的抽獎可以確認資格'; end if;
  if p_winner_index < 0 or p_winner_index >= jsonb_array_length(raffle.winners) then raise exception '找不到這個中獎名額'; end if;

  updated_winner := jsonb_set(raffle.winners -> p_winner_index, '{qualification_confirmed}', to_jsonb(p_qualified), true);
  update public.raffles
  set winners = jsonb_set(winners, array[p_winner_index::text], updated_winner, false)
  where id = raffle.id
  returning * into raffle;

  return jsonb_build_object('winners', raffle.winners);
end;
$$;

create or replace function public.cancel_member_raffle_review(p_raffle_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  raffle public.raffles%rowtype;
begin
  if lower(coalesce(auth.jwt() ->> 'email', '')) not in ('asd0578236@gmail.com', 'nt860806@gmail.com') then
    raise exception '僅限團長取消抽獎';
  end if;

  update public.raffles
  set status = 'cancelled'
  where id = p_raffle_id and status = 'review'
  returning * into raffle;
  if not found then raise exception '找不到待審核的抽獎結果'; end if;

  return jsonb_build_object('status', raffle.status);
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
  if jsonb_array_length(raffle.winners) = 0 or exists (
    select 1 from jsonb_array_elements(raffle.winners) as winner(value)
    where coalesce((winner.value ->> 'qualification_confirmed')::boolean, false) is not true
  ) then
    raise exception '請先確認所有中獎者都符合資格';
  end if;

  insert into public.raffle_winner_notifications (raffle_id, user_id, event_title, prize_name)
  select raffle.id, (winner.value ->> 'member_id')::uuid, raffle.title, winner.value ->> 'prize_name'
  from jsonb_array_elements(raffle.winners) as winner(value)
  on conflict (raffle_id, user_id) do nothing;

  update public.raffles set status = 'drawn' where id = raffle.id;
  return jsonb_build_object('status', 'drawn', 'published_at', publish_time);
end;
$$;

revoke all on function public.set_member_raffle_winner_qualification(uuid, integer, boolean) from public, anon;
revoke all on function public.cancel_member_raffle_review(uuid) from public, anon;
revoke all on function public.publish_member_raffle(uuid) from public, anon;
grant execute on function public.set_member_raffle_winner_qualification(uuid, integer, boolean) to authenticated;
grant execute on function public.cancel_member_raffle_review(uuid) to authenticated;
grant execute on function public.publish_member_raffle(uuid) to authenticated;
