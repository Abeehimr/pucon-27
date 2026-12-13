# PUCON decision log

## Approval process

Record each new decision here before adoption. Assign an ID and identify the workstreams affected, options considered, recommendation and trade-offs. Bring the decision to the user and wait for explicit approval before adopting it or implementing dependent work. Work that does not depend on the answer can continue. Record the user's answer and date when available. Keep rejected decisions and link superseded decisions to their replacements.

Use **Proposed**, **Approved**, **Rejected** or **Superseded**. A proposed entry, silence or a code commit does not constitute approval.

## Previously confirmed V2 baseline

These decisions come from the V2 questionnaire. Consult [PRD.md](PRD.md) for the full behavior and [TRD.md](TRD.md) for its technical context.

| ID | Decision |
|---|---|
| D-002 | **Approved.** Account-free registration. The captain is the first participant and submits one module at a time. CNIC lookup shows masked read-only data. New cards require no email verification. |
| D-003 | **Approved.** Fixed entry fees, FCIT eligibility from the captain’s email domain, and the larger of the FCIT or code discounts. Captains submit transfer information plus a receipt before registration. |
| D-004 | **Approved.** Admin-configured module rules and caps, with no saved drafts or slot holds. Quiz has exactly three participants and Junior CP requires semesters 1–4. |
| D-005 | **Approved.** One admin role with Google sign-in, roster corrections, offline follow-up on reversals, and a separate audited full-CNIC export. |
| D-006 | **Approved.** Pages, FastAPI on Cloudflare Workers, Supabase Free PostgreSQL and private storage, organization SMTP on port 465, and no metered overages. Runtime compatibility still needs testing. |
| D-007 | **Approved.** Email the captain after submission and each participant after confirmation. Retry failed deliveries. Defer payment gateway, participant status lookup and additional admin roles to V3. |
| D-008 | **Approved.** Work module by module in separate branches. Commit each completed point, hand off each module for user testing, and merge only after the user approves that module. |

## Open decisions

### D-001 V2 workstream split

**Proposed.** Adopt the [workstream split and dependency map](todo.md#v2-registration). Separate the public flow, data, finance, admin and reporting work so they can be built and tested independently where their contracts permit. The alternative is fewer, larger milestones with fewer handoffs and less parallel progress. This decision affects planning and commit boundaries.

### Decisions to prepare

- Define API contracts and database constraints before implementing the workstreams that share them.
- Confirm launch inputs for fees, deadlines, caps, FCIT domains, payment instructions, support contact and approved admin addresses. Keep credentials out of this log.
- Bring any required stack change back for approval if free-tier validation fails.
