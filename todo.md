# PUCON checklist

## V1 site

- [x] Ship home, 17 module pages, Highlights, Event Timeline and Registration.
- [x] Add brand artwork, responsive navigation, illustrations and motion controls.
- [ ] Confirm event date, schedule, rules and prizes.

## V2 registration

- [x] Agree scope and decisions.
- [ ] For each open workstream, commit in its own branch, hand off tests and merge after organizer approval.

### V2-A · Docker and API foundation

- [x] Set up FastAPI, uv and local PostgreSQL in Docker.
- [ ] Recheck receipt and data persistence and fixture isolation with `./scripts/check-docker.sh`.

### V2-B · Module rules and availability

- [x] Seed closed modules and implement eligibility, deadlines and capacity.
- [ ] Run `./scripts/check-module-settings.sh`.

### V2-C · Participant cards

- [x] Add protected card storage, CNIC lookup and read-only reuse on the registration page.
- [ ] Run `./scripts/check-participant-cards.sh` and verify synthetic cards in the browser.

### V2-D · Pricing and discounts

- [x] Add module fees, FCIT discounts, codes and live pricing.
- [ ] Verify live pricing and invalid codes in the browser.

### V2-E · Private receipts

- [x] Validate and preview receipts and store them privately on submission.
- [ ] Run `./scripts/check-receipts.sh` and check the browser upload and preview.

### V2-F · Registration submission

- [x] Save pending entries, cards, rosters, bills and payment evidence with duplicate, retry and capacity checks.
- [ ] Run `./scripts/check-registrations.sh` and submit a complete test entry in the browser.

### V2-G1 · Public registration redesign

- [x] Implement module selection, team setup, individual participant screens, discount, payment and confirmation.
- [x] Restore unfinished inputs and step on refresh. Enforce names for team-capable modules.
- [ ] Verify the complete flow on mobile and desktop against the fixture stack.

### V2-G2 · Admin redesign

- [x] Add analytics-first navigation, separate registration review, module settings, discounts and audit pages.
- [ ] Verify navigation, filters, registration review and session lock in the browser.

### V2-H · Local admin and audit

- [x] Add restricted database roles, keychain launch, private sessions and audit records.
- [ ] Run `./scripts/check-local-admin.sh` and verify keychain launch.

### V2-I · Admin settings

- [x] Add organizer controls for module rules, fees, availability and discount codes.
- [ ] Verify public pricing and availability reflect saved admin settings.

### V2-J · Registration and payment admin

- [x] Add private review, receipt access, corrections, confirmation, cancellation and reversal.
- [ ] Verify payment review and receipt access through the server’s SSH tunnel.

### V2-L · Analytics and export

- [x] Add shared reporting filters, charts, pagination and standard CSV.
- [ ] Verify filters and CSV in the browser and the Docker release check.

### V2-M · Integration and launch

- [x] Prepare Caddy, production containers and a release test.
- [x] Add reviewed-source deployment, paired backups, cron installation and staged recovery.
- [ ] Run `./scripts/check-production.sh`, review mobile and accessibility, and approve the release branch.
- [ ] Run `./scripts/check-production-operations.sh` to verify a fresh install, upgrade, backup and restore before promoting to local `master`.
- [ ] Confirm the hostname and DNS. Configure Caddy networking, credentials, payment and contact details, fees and module rules.
- [ ] Deploy with registration closed and install cron. Verify HTTPS, the existing app and shared admin settings.
- [ ] Approve launch and verify the intended modules open.

## V3 backlog

### V3-A · Payment gateway

- [ ] Approve a provider and test checkout, verified callbacks and manual transfer.

### V3-B · Participant status

- [ ] Approve account-free verification and add a read-only status view for the participant’s own entries.

### V3-C · Staff roles

- [ ] Approve a permission matrix and enforce role and module scope across admin operations.

### V3-D · Email notifications

- [x] Queue submission and confirmation emails, add manual rejection and retry, and show delivery status.
- [x] Configure the sender address and name through the production env and hold restored email jobs for review.
- [x] Verify all three messages with the local TLS inbox.
- [ ] Send a test to an organizer-controlled inbox through Gmail on port 465 before enabling the worker on fydp.

### Deferred admin export

- [ ] Add a separate audited full-CNIC export if requested.
