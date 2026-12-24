# Supabase production migration status

Checked: 2026-12-24 (Asia/Taipei)

| Migration | Supabase production project | Status |
| --- | --- | --- |
| `202612210001_member_edit_bonus_card_groups.sql` | `tiyiunqlakedwusawmag` (`twice-shared-data`) | **Not applied.** The production database still has the earlier 6-argument `update_member_order_preferences` function, and the 8-argument function from this migration is absent. Apply only after the preview is approved. |

This file records observed production state. Update the status and checked date after applying or verifying a migration.
