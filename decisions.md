# PUCON decision log

## Approval process

Record each new decision here before adoption. Assign an ID and identify the workstreams affected, options considered, recommendation and trade-offs. Bring the decision to the user and wait for explicit approval before adopting it or implementing dependent work. Work that does not depend on the answer can continue. Record the user's answer and date when available. Keep rejected decisions and link superseded decisions to their replacements.

Use **Proposed**, **Approved**, **Rejected** or **Superseded**. A proposed entry, silence or a code commit does not constitute approval.

## Previously confirmed V2 baseline

These decisions come from the V2 questionnaire. Consult [PRD.md](PRD.md) for the full behavior and [TRD.md](TRD.md) for its technical context.

| ID | Decision |
|---|---|
| D-002 | **Approved.** Account-free registration. The captain is the first participant and submits one module at a time. The original masking decision is superseded by D-014. New cards require no email verification. |
| D-003 | **Approved.** Fixed entry fees, FCIT eligibility from the captain’s email domain, and the larger of the FCIT or code discounts. Captains submit transfer information plus a receipt before registration. |
| D-004 | **Approved.** Admin-configured module rules and caps, with no saved drafts or slot holds. Quiz has exactly three participants and Junior CP requires semesters 1–4. |
| D-005 | **Approved.** One admin role with Google sign-in (superseded by D-019), roster corrections, offline follow-up on reversals, and a separate audited full-CNIC export (deferred by D-025). |
| D-006 | **Superseded for backend hosting by D-009.** Pages, FastAPI on Cloudflare Workers, Supabase Free PostgreSQL and private storage, organization SMTP on port 465, and no metered overages. |
| D-007 | **Superseded for email timing by D-010.** Email the captain after submission and each participant after confirmation. Retry failed deliveries. Defer payment gateway, participant status lookup and additional admin roles to V3. |
| D-008 | **Approved.** Work module by module in separate branches. Commit each completed point, hand off each module for user testing, and merge only after the user approves that module. |
| D-009 | **Frontend hosting superseded by D-022.** Keep the frontend on Cloudflare Pages. Use Docker Compose for FastAPI and PostgreSQL across environments, with local databases for development and testing and private receipt storage. Maintain the Docker image and Compose files in the repository. |
| D-010 | **Approved.** Keep the registration backend and payment confirmation in V2. Move email delivery, retries, the local test inbox and SMTP verification to V3-D. |
| D-011 | **Approved.** Use Python 3.13 and PostgreSQL 17 across Docker environments. If Docker access is blocked, pause module review until the runtime checks can run in the agent session. |
| D-012 | **Approved.** Use uv for backend dependency management and Docker dependency installation. |
| D-013 | **Approved.** V2-B uses versioned SQL and a read-only module API. Opening requires an explicit team-size range. Deadline and entry cap are optional. |
| D-014 | **Approved.** Put participant cards on the real registration page. During open registration, a CNIC or B-form number alone can retrieve full read-only card details. This supersedes masking in D-002. Storage protection and rate limits still apply. |
| D-015 | **Approved.** Accept semesters 1–8 for students. Keep the nonstudent option and the Junior CP limit of semesters 1–4. |
| D-016 | **Approved.** Show pricing on the real registration page. An invalid code shows an error and clears the field. Equal savings produce the same total. Every registration bill stays positive. |
| D-017 | **Approved.** Add transfer details and a receipt preview to registration in V2-E. Validate the image without saving it. Write the receipt to private storage only with final submission in V2-F. |
| D-018 | **Approved.** Each captain can lead one active entry per module and can join other rosters as a teammate. Save amount mismatches as pending and flag them. Configure transfer instructions and organizer contact for the real form. |
| D-019 | **Production access superseded by D-023.** Run a separate local admin app, use SSH to reach production PostgreSQL, store its DB password in the OS keychain, and pair the browser with a private per-launch link. Give the public API a restricted DB role. Future receipt review will use private SSH access. |
| D-020 | **Approved.** Require team sizes and a positive fee before opening. Lock team size and semester rules while active entries exist. Discount definitions stay fixed after creation. Disable and replace a code when an offer changes. |
| D-021 | **Approved.** Deploy the backend Compose stack on the organizer’s Docker server. Keep the existing app on host port 80 and give FastAPI a separate, available loopback host port. D-022 extends this to the frontend and Caddy. |
| D-022 | **Approved.** Deploy the frontend as a Docker image on the same server and use the existing Caddy setup for HTTPS. Serve frontend and API under one public hostname and preserve the existing application. |
| D-023 | **Approved.** Run the private admin as an always-running Docker service on the organizer’s server. Reach the admin HTTP port through SSH, pair with a one-time link, use a mounted database secret and read receipts from a read-only volume. Keep the keychain launcher for local development. |
| D-024 | **Approved.** Fix participant details without changing CNIC. Flag affected rosters if academic corrections make them ineligible. Keep original receipts. Correct or resolve payment flags before confirmation and block confirmed payment edits that introduce a mismatch or reused reference. Reversal and cancellation require an audit reason. |
| D-025 | **Approved.** Share filters across registration reporting, dashboard analytics and CSV. The regular CSV has one row per registration. Defer the full-CNIC export. |
| D-026 | **Approved.** Prepare the deployment branch for review before touching the server. The existing Caddy container shares a Docker network with the frontend and API. Supply the production hostname later. Keep PostgreSQL and admin off the proxy network. |

## Workstream split

### D-001 V2 workstream split

**Approved.** Use the [workstream split and module checklists](todo.md#v2-registration) to build and review the public flow, data, finance, admin and reporting work independently where their contracts permit.

### Decisions to prepare

- Define API contracts and database constraints before implementing the workstreams that share them.
- Confirm launch inputs for fees, deadlines, caps, FCIT domains, payment instructions, support contact and production SSH access. Keep credentials out of this log.
- Confirm the public PUCON hostname and how Caddy reaches the Docker upstreams before V2 deployment.
