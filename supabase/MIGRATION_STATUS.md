# Supabase production migration status

Checked: 2026-12-26 (Asia/Taipei)

Project: `tiyiunqlakedwusawmag` (`twice-shared-data`, production).

| Migration | Status | Verification |
| --- | --- | --- |
| `202612210001_member_edit_bonus_card_groups.sql` | **Applied** via Supabase SQL Editor on 2026-12-24 | The 8-argument `update_member_order_preferences` RPC exists. |
| `202612240001_backfill_legacy_bonus_card_groups.sql` | **Applied** via Supabase SQL Editor on 2026-12-24 | 28 eligible legacy product rows; 0 missing `舊制特典組` rows. The migration's in-transaction count assertion passed. |
| `202612260001_bonus_entitlement_event_ledger.sql` | **Applied via Supabase SQL Editor on 2026-12-26** | Adds an append-only event ledger and an idempotent order-data mirror trigger for earned entitlement snapshots and reversals. The migration checks order count and verifies every source snapshot/reversal has a ledger row. RLS is enabled; access is granted to `service_role` only. |

Order data integrity was checked before and after the backfill. Both checks returned 530 orders, 905,480 bytes of `orders.data`, and the same aggregate JSON digest (`d841e7468023fd916dde4646ff7e8863`). The 14 orders containing legacy bonus fields remain intact. The backfill does not update `orders.data`. The 2026-12-26 ledger migration completed successfully after replacing unsupported `jsonb_object_length` with a `jsonb_object_keys` count. It ran in a transaction and passed the order-count and source-event checks.
