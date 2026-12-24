# Migration status

The multi bonus card group migrations are prepared on `feature/multi-bonus-card-groups` and have **not** been applied to the production Supabase project.

Apply in this order after the Preview is approved:

1. `migrations/202612210001_member_edit_bonus_card_groups.sql` — validates per-group member choices and stores them without replacing other order JSON fields.
2. `migrations/202612240001_backfill_legacy_bonus_card_groups.sql` — copies each legacy product rule into a `舊制特典組` definition. Legacy fields remain in place, and this migration does not update `orders.data`.
3. Run `verification/202612240001_bonus_group_backfill_check.sql`. The first query must return `0` missing legacy group rows. Review the group copy counts and legacy-order count in the remaining results.

The backfill migration includes an in-transaction assertion comparing the eligible legacy product count with the resulting group definitions; it rolls back if the counts differ. Order payloads are intentionally preserved for read compatibility and should not be bulk rewritten as part of this migration.
