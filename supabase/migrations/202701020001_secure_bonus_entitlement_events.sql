-- Defense in depth for the service-role-only entitlement ledger.
begin;
alter table public.bonus_card_entitlement_events enable row level security;
revoke all on public.bonus_card_entitlement_events from public, anon, authenticated;
grant all on public.bonus_card_entitlement_events to service_role;
commit;
