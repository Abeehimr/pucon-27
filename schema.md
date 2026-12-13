# PUCON database schema

V2 will track its PostgreSQL schema here. No database migrations have been created yet. The areas below come from the technical requirements and describe planned data, with physical table and column names pending approval.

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
| Pending first migration | Pending schema approval | No implemented schema yet. |
