# PUCON PostgreSQL schema

[Versioned SQL migrations](backend/migrations/) define columns, defaults, indexes and constraints. Update this index with every approved migration. The runner records applied versions in `schema_migrations`.

## Migration index

- `001` (D-013) creates `module_settings`. `002` seeds 17 closed modules with approved Quiz and Junior CP rules.
- `003` (D-014) creates `participant_cards`, lookup limits and `pgcrypto`. `004` (D-015) limits semesters to 1–8.
- `005` (D-003, D-016) adds module fees, FCIT savings and global `discount_codes`.
- `006` (D-018) creates `registrations`, `registration_members`, `registration_payments` and the active capacity view.
- `007` (D-019) restricts runtime roles and creates admin audit and payment-review records.
- `008` (D-020) enforces opening rules and adds audited module and discount operations.
- `009` (D-023, D-024) adds audited registration management and normalizes transfer and roster keys.
- `010` (D-028) requires a team name for new entries and roster corrections whenever the module allows teams.

- `011` assigns each participant card a stable UUID for admin lookup, edits and roster changes. Existing internal relationships and registration digests are preserved.

- `012` adds exact-CNIC lookup, audited bulk state changes and permanent deletion of cancelled registrations. Deleted submission keys prevent retrying a deleted entry. A private queue tracks receipt cleanup.

- `013` adds admin-only participant UUID lookup by exact CNIC digest, including cards without a registration.
- `014` adds `registration_mail`, which queues notices on submission and payment confirmation and supports admin-triggered rejection and retry. `pucon_mail` can read and update the queue and read the captain address through a restricted view.
- `015` allows the existing `registration_deleted` audit event so cancelled entries can be permanently deleted.
- `016` lets organizers edit the Quiz Competition team-size bounds through module settings.
- `017` lets organizers edit or clear the Junior Competitive Programming semester bounds through module settings.

- `018` (D-035) adds `module_settings.allow_non_students` and exposes it on `registration_modules`. Existing modules without semester bounds allow non-students. New modules default to students only. The audited settings function locks eligibility while entries are pending or confirmed. Submissions, roster edits and admin warnings use the same student rules.

- `019` (D-036) seeds Maze Solver and Innovate and Pitch as closed, students-only modules. Fee and team sizes remain unset.

- `020` (D-037) lowers the Quiz minimum to one only when both limits are three. Existing registrations and all other ranges remain unchanged.

## Data and access

- Cards have an internal ID, a unique keyed lookup digest and an encrypted CNIC or B-form number. Rate limits store digested client addresses.
- A registration links a module and captain to ordered participant memberships and one payment. It keeps an immutable bill in integer paisa. Active captain and roster indexes prevent duplicates, and an idempotency key protects retries.
- Payment records store the transfer details and opaque receipt reference. The image lives in the private volume. Keep receipt and database backups paired.
- `pucon_public` uses bounded registration operations. `pucon_admin` uses private views and audited mutations. The owner applies migrations. Timestamps are stored with time zone and organizer date filters use Pakistan time.
- `021` adds module_settings.allow_repeat_entries (boolean, default false) and exposes it through registration_modules. Module-locked writes replace the active captain and roster unique indexes. Active team names must be distinct per module after case and whitespace normalization.
