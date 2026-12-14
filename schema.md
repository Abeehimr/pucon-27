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
| `003_participant_cards.sql` | D-014 | Adds `participant_cards`, `participant_lookup_limits` and the PostgreSQL `pgcrypto` extension. |
| `004_limit_semesters_to_eight.sql` | D-015 | Narrows participant and module semester constraints to 1–8. |
| `005_pricing_discounts.sql` | D-003, D-016 | Adds per-module fee and FCIT discount settings plus global discount codes. |
| `006_registration_submission.sql` | D-018 | Adds registrations, roster memberships, payment evidence and an active-entry count view. |
| `007_local_admin_roles.sql` | D-019 | Creates restricted runtime roles, bounded registration operations, a payment-review view and the admin audit table. |
| `008_admin_module_settings.sql` | D-020 | Requires pricing for open modules, preserves Quiz and Junior CP rules, and adds audited local admin settings operations. |
| `009_admin_registrations.sql` | D-023, D-024 | Adds secured registration-management views and functions, normalizes transfer keys and migrates roster keys. |

## V2-B tables

`schema_migrations` records each applied file stem in the text primary key `version`. Its required `applied_at` field uses `timestamptz` and defaults to the database transaction timestamp.

`module_settings` uses the public module `slug` as its text primary key. Required boolean `is_open` defaults to false. The remaining fields are nullable with no defaults.

- `min_team_size` and `max_team_size` are integers set together. The minimum is positive and the maximum is at least the minimum. Opening requires both.
- `min_semester` and `max_semester` are integers set together, with ordered values within 1–8. An unset pair means no module-specific semester restriction.
- `deadline_at` is a `timestamptz`. An unset value means no deadline.
- `entry_cap` is a positive integer when present. An unset value means no cap.

Both tables have primary-key indexes. Neither stores participant data or requires foreign keys in V2-B.

## V2-C tables

`participant_cards` has a generated bigint `id` primary key for internal joins. It stores a required unique 32-byte HMAC digest in `id_digest` and the encrypted normalized ID in required `encrypted_id`. The raw ID is never stored in a plaintext column. Required text fields are `full_name`, `email`, and `phone`, with the phone stored in +923 format. Nullable fields are integer `semester` (1–8), `institution`, and `degree`. Students require both academic text fields. Required `created_at` uses `timestamptz` and defaults to the database transaction timestamp.

`participant_lookup_limits` stores a keyed digest of the request's client address as its primary key, integer `attempts` (1–12), and indexed `expires_at` as `timestamptz`. All fields are required. The lookup expires old rows and does not store raw addresses. Neither table adds foreign keys in V2-C.

## V2-D pricing

`module_settings` adds nullable `fee_paisa` (a positive integer when set) and optional `fcit_discount_kind` and `fcit_discount_value`, which are set together. A missing fee means quotes are unavailable for that module.

`discount_codes` uses an uppercase `code` of 1–32 ASCII letters, digits, hyphens or underscores as its primary key. Codes start with a letter or digit. Required `kind` is `fixed` or `percentage`, and required integer `value` is a positive paisa amount or 1–9,999 basis points. The required boolean `enabled` defaults to false. The same discount units and limits apply to FCIT settings. No real prices or codes are seeded.

## V2-E receipt files

V2-E adds no database tables. The validation endpoint inspects the image without storing it. The private-volume helper generates an opaque file reference and can remove it after a failed submission. V2-F adds the database association with a registration and its transfer evidence.

## V2-F registrations

`registrations` stores the public UUID `id`, the module and captain foreign keys, optional team name, keyed roster digest, status, timestamp and billed price snapshot. The snapshot records the fee, saving and amount due as paisa, plus the selected discount source and applied code when relevant. A unique idempotency UUID and keyed request digest prevent duplicate writes on retry. Partial unique indexes by module prevent an active captain or identical roster from submitting again. Cancelled entries do not count against those indexes or capacity.

`registration_members` links each registration to participant cards by position, with the first position reserved for the captain. A unique constraint prevents repeat members. `registration_payments` stores one row per registration with the original transfer reference, indexed normalized transfer key, sender, positive amount paid in paisa, amount mismatch and duplicate-reference flags, and a unique opaque private receipt filename.

`registration_modules` exposes module settings with a count of pending and confirmed entries. Submission reads this count after locking the module row.

## V2-H admin roles and audit

`admin_audit` stores a generated bigint primary key, database role as `actor`, a text `action` (currently `session_opened`) and UTC-aware `occurred_at`. The database records the actor from the login role and sets the timestamp. The admin app role can read events and append session events through `pucon_api.record_admin_session()`. It has no direct write or delete access to the audit table.

`pucon_public` reads registration settings, exact card and code matches, and exact retry results through the allowed view and functions. It appends cards and whole registrations and manages its rate-limit counters. It cannot edit existing cards, rosters, fees, registration statuses, payment evidence or audit events. The payment-review view derives duplicate-reference flags for both entries without allowing the public role to modify earlier payments. The migration owner retains schema privileges. Set the runtime role passwords interactively before enabling login.

## V2-I admin settings

Open modules require a positive fee. Migration 008 closes legacy open modules without a fee. Quiz team size is fixed at three and Junior CP restricts semesters to 1–4.

`admin_audit` adds optional `resource_key` text and before-and-after JSONB settings. The admin role can use specific functions to update module settings, create active codes, and disable codes. The functions hold the module or code lock while writing the change and audit record together. Settings changes do not update existing registrations or bills.

## V2-J registration management

`registrations.review_bill` flags a possible discount eligibility change after a captain change or a change to the captain’s email domain. It does not alter the stored fee. Active roster keys derive from sorted internal participant IDs. Migration 009 recalculates existing keys, so future submissions and organizer edits use the same duplicate check without using the encrypted CNIC.

The private payment-review view computes duplicate references from the current normalized transfer keys, excluding cancelled counterparts. The private registration detail view derives roster eligibility from current participant cards and module rules. It joins the payment record and preserves the original receipt reference. The admin role receives SELECT on the private views and execute rights on audited correction and status functions. The public role cannot use those views or functions.
