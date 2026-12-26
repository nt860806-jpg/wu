-- Append-only mirror of order-local bonus entitlement snapshots and reversals.
-- The application continues to persist order state through the existing orders API;
-- this ledger makes each earned/reversal event durable and idempotent.
begin;

create table if not exists public.bonus_card_entitlement_events (
  event_id text primary key,
  order_id text not null,
  group_id text not null,
  event_kind text not null check (event_kind in ('earned', 'reversal')),
  trigger_order_created_at timestamptz,
  entitlement_delta integer not null default 0,
  payload jsonb not null,
  recorded_at timestamptz not null default now()
);

create index if not exists bonus_card_entitlement_events_group_order_idx
  on public.bonus_card_entitlement_events (group_id, trigger_order_created_at, order_id);

revoke all on public.bonus_card_entitlement_events from anon, authenticated;
grant all on public.bonus_card_entitlement_events to service_role;

create or replace function public.sync_bonus_card_entitlement_events()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_snapshot jsonb;
  v_reversal jsonb;
begin
  if jsonb_typeof(new.data -> 'bonusCardGroupEntitlementSnapshots') = 'object' then
    for v_snapshot in
      select value from jsonb_each(new.data -> 'bonusCardGroupEntitlementSnapshots')
    loop
      if coalesce(v_snapshot ->> 'eventId', '') <> '' and coalesce(v_snapshot ->> 'groupId', '') <> '' then
        insert into public.bonus_card_entitlement_events (
          event_id, order_id, group_id, event_kind, trigger_order_created_at, entitlement_delta, payload
        ) values (
          v_snapshot ->> 'eventId', new.id, v_snapshot ->> 'groupId', 'earned',
          nullif(v_snapshot ->> 'triggerOrderCreatedAt', '')::timestamptz,
          greatest(coalesce((v_snapshot ->> 'newlyEntitledQuantity')::integer, 0), 0), v_snapshot
        ) on conflict (event_id) do nothing;
      end if;
    end loop;
  end if;

  if jsonb_typeof(new.data -> 'bonusCardGroupEntitlementReversals') = 'array' then
    for v_reversal in
      select value from jsonb_array_elements(new.data -> 'bonusCardGroupEntitlementReversals')
    loop
      if coalesce(v_reversal ->> 'eventId', '') <> '' and coalesce(v_reversal ->> 'groupId', '') <> '' then
        insert into public.bonus_card_entitlement_events (
          event_id, order_id, group_id, event_kind, entitlement_delta, payload
        ) values (
          v_reversal ->> 'eventId', new.id, v_reversal ->> 'groupId', 'reversal',
          -greatest(coalesce((v_reversal ->> 'reversedEntitlementQuantity')::integer, 0), 0), v_reversal
        ) on conflict (event_id) do nothing;
      end if;
    end loop;
  end if;
  return new;
end;
$$;

drop trigger if exists orders_sync_bonus_card_entitlement_events on public.orders;
create trigger orders_sync_bonus_card_entitlement_events
after insert or update of data on public.orders
for each row execute function public.sync_bonus_card_entitlement_events();

do $$
declare
  v_orders_before bigint;
  v_orders_after bigint;
  v_source_events bigint;
  v_ledger_events bigint;
  v_missing_events bigint;
begin
  select count(*) into v_orders_before from public.orders;
  select
    coalesce((select sum((select count(*) from jsonb_object_keys(case when jsonb_typeof(order_row.data -> 'bonusCardGroupEntitlementSnapshots') = 'object'
      then order_row.data -> 'bonusCardGroupEntitlementSnapshots' else '{}'::jsonb end))) from public.orders order_row), 0)
    + coalesce((select sum(jsonb_array_length(case when jsonb_typeof(order_row.data -> 'bonusCardGroupEntitlementReversals') = 'array'
      then order_row.data -> 'bonusCardGroupEntitlementReversals' else '[]'::jsonb end)) from public.orders order_row), 0)
  into v_source_events;

  insert into public.bonus_card_entitlement_events (
    event_id, order_id, group_id, event_kind, trigger_order_created_at, entitlement_delta, payload
  )
  select snapshot.value ->> 'eventId', order_row.id, snapshot.value ->> 'groupId', 'earned',
    nullif(snapshot.value ->> 'triggerOrderCreatedAt', '')::timestamptz,
    greatest(coalesce((snapshot.value ->> 'newlyEntitledQuantity')::integer, 0), 0), snapshot.value
  from public.orders order_row
  cross join lateral jsonb_each(case when jsonb_typeof(order_row.data -> 'bonusCardGroupEntitlementSnapshots') = 'object'
    then order_row.data -> 'bonusCardGroupEntitlementSnapshots' else '{}'::jsonb end) snapshot
  where coalesce(snapshot.value ->> 'eventId', '') <> '' and coalesce(snapshot.value ->> 'groupId', '') <> ''
  on conflict (event_id) do nothing;

  insert into public.bonus_card_entitlement_events (
    event_id, order_id, group_id, event_kind, entitlement_delta, payload
  )
  select reversal.value ->> 'eventId', order_row.id, reversal.value ->> 'groupId', 'reversal',
    -greatest(coalesce((reversal.value ->> 'reversedEntitlementQuantity')::integer, 0), 0), reversal.value
  from public.orders order_row
  cross join lateral jsonb_array_elements(case when jsonb_typeof(order_row.data -> 'bonusCardGroupEntitlementReversals') = 'array'
    then order_row.data -> 'bonusCardGroupEntitlementReversals' else '[]'::jsonb end) reversal
  where coalesce(reversal.value ->> 'eventId', '') <> '' and coalesce(reversal.value ->> 'groupId', '') <> ''
  on conflict (event_id) do nothing;

  select count(*) into v_orders_after from public.orders;
  select count(*) into v_ledger_events from public.bonus_card_entitlement_events;
  select count(*) into v_missing_events
  from (
    select snapshot.value ->> 'eventId' as event_id
    from public.orders order_row
    cross join lateral jsonb_each(case when jsonb_typeof(order_row.data -> 'bonusCardGroupEntitlementSnapshots') = 'object'
      then order_row.data -> 'bonusCardGroupEntitlementSnapshots' else '{}'::jsonb end) snapshot
    where coalesce(snapshot.value ->> 'eventId', '') <> ''
    union all
    select reversal.value ->> 'eventId' as event_id
    from public.orders order_row
    cross join lateral jsonb_array_elements(case when jsonb_typeof(order_row.data -> 'bonusCardGroupEntitlementReversals') = 'array'
      then order_row.data -> 'bonusCardGroupEntitlementReversals' else '[]'::jsonb end) reversal
    where coalesce(reversal.value ->> 'eventId', '') <> ''
  ) source_event
  left join public.bonus_card_entitlement_events ledger using (event_id)
  where ledger.event_id is null;
  if v_orders_before <> v_orders_after then
    raise exception 'Bonus event ledger migration changed order count: before %, after %', v_orders_before, v_orders_after;
  end if;
  if v_missing_events > 0 then
    raise exception 'Bonus event ledger migration left % source events without ledger rows (source %, ledger %)', v_missing_events, v_source_events, v_ledger_events;
  end if;
end;
$$;

commit;
