# PUCON database schema

V2 will track its PostgreSQL schema here. The migration record tracks schema implemented in the repository. Areas without a migration remain planned.

| Data area | Workstream | Purpose |
|---|---|---|
| Module settings | V2-B | Availability, deadlines, capacity and eligibility. |
| Participant cards | V2-C | Reusable identity, contact and student details. |
| Pricing and discount codes | V2-D | Entry fees and discount definitions. |
| Receipt references and payment evidence | V2-E, V2-F | Private receipt references and manual transfer details linked to an entry. |
| Registrations and members | V2-F | Entry status, captain, roster and submitted bill. |
| Admin audit history | V2-H | Administrative changes and sensitive exports. |

## V3 additions

V3-D adds email delivery records for notification status, deduplication and retries.

## Migration record

For each approved change, record the migration file, decision ID and changes to tables or existing data. Document columns, types, defaults, nullability, key relationships, constraints, indexes and sensitive data handling where applicable. Update this file in the same commit as the migration and keep real participant or payment data out of examples.

| Migration | Decision | Changes |
|---|---|---|
| `001_module_settings.sql` | D-013 | Creates `module_settings`. The runner creates `schema_migrations` to track applied versions. |
| `002_seed_module_settings.sql` | D-013 | Seeds all 17 modules as closed and sets the confirmed Quiz and Junior CP rules. |

## V2-B tables

`schema_migrations` records each applied file stem in the text primary key `version`. Its required `applied_at` field uses `timestamptz` and defaults to the database transaction timestamp.

`module_settings` uses the public module `slug` as its text primary key. Required boolean `is_open` defaults to false. The remaining fields are nullable with no defaults.

- `min_team_size` and `max_team_size` are integers set together. The minimum is positive and the maximum is at least the minimum. Opening requires both.
- `min_semester` and `max_semester` are integers set together, with ordered values within 1–12. An unset pair means no module-specific semester restriction.
- `deadline_at` is a `timestamptz`. An unset value means no deadline.
- `entry_cap` is a positive integer when present. An unset value means no cap.

Both tables have primary-key indexes. Neither stores participant data or requires foreign keys in V2-B.
