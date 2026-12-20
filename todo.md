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
- [x] Verify live pricing and invalid codes in the browser.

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

## Registration improvements

### 1 · Registration UI

- [x] Center all steps and align the heading and progress bar.
- [x] Improve typography, spacing, focus and step navigation.
- [x] Adapt team, participant and fee layouts to desktop and mobile.
- [x] Place payment details beside the receipt panel on desktop.
- [x] Group the picker, help, status and preview in one panel.
- [x] Support clear replacement and removal with validation feedback.
- [x] Hide the registration ID on the success screen.
- [x] Check both builds for the temporary test banner.
- [x] Test navigation, refresh recovery and submission locally.
- [x] Obtain approval and merge.

### 2 · Non-student eligibility

- [x] Add migration 018 and preserve existing eligibility.
- [x] Expose the setting through both APIs and add the admin checkbox.
- [x] Audit changes and lock them for pending or confirmed entries.
- [x] Apply semester limits only to students.
- [x] Validate new cards, saved cards and restored drafts.
- [x] Enforce eligibility on submission and admin roster corrections.
- [x] Update schema and decisions log.
- [x] Test mixed rosters, eligibility changes and locks locally.
- [x] Obtain approval and merge.

### 3 · Competition catalog

- [x] Add Maze Solver under Robotics.
- [x] Add Innovate and Pitch under Creative.
- [x] Create unique branded icons and banners for both.
- [x] Verify both pages, homepage filters and registration options.
- [x] Seed both closed and students-only in migration 019 with no fees or team sizes.
- [x] Derive counts from the catalog and verify 19 modules.
- [x] Update schema and decisions log.
- [x] Verify admin settings, analytics and reporting locally.
- [x] Obtain approval and merge.

### Final test-site deployment

- [x] Run regression checks after all three approvals.
- [x] Back up the isolated test database and receipts.
- [x] Deploy only to the HTTPS test site and apply both migrations.
- [x] Verify existing data, all modules, registration and private admin.
- [x] Confirm the temporary warning is gone and test payment instructions remain.

## Registration flow simplification

### 4 · Quiz team size

- [x] Add migration 020 to change Quiz Competition from exactly 3 to 1–3 participants where the original limits still apply.
- [x] Preserve existing registrations, custom limits and the admin lock on active entries.
- [x] Show the 1–3 choice including the captain. Keep the team name required even for one participant.
- [x] Update fixtures, schema and decisions log.
- [x] Test fresh installs and upgrades with an active entry. Accept 1, 2 and 3 participants and reject 4.
- [x] Obtain approval and merge.

### 5 · Module selection and navigation

- [x] Advance on tap, click or keyboard activation of an open module. Remove the separate Continue button.
- [x] Go directly to team setup or Participant 1 according to the module rules.
- [x] Keep unavailable modules disabled. Confirm before clearing entered details when switching modules.
- [x] Move Back to the top left of each registration step after module selection. Keep Start over separate.
- [x] Test browser Back, repeat selection, progress and draft recovery on mobile and desktop.
- [x] Obtain approval and merge.

### 6 · One form per participant

- [x] Label each step Participant 1 of N, Participant 2 of N and so on. Identify Participant 1 as captain.
- [x] Show CNIC or B-form, name, email, phone, semester, institution and degree together. Hide academic fields for non-students.
- [x] Look up a complete, valid CNIC automatically. Ignore stale results and handle lookup failures inline.
- [x] Fill saved details in place as read-only. Keep correction guidance and let eligible participants continue.
- [x] Use one primary button to confirm and advance. Take the last participant to fee review.
- [x] Block incomplete, duplicate or ineligible entries. Recheck saved cards on refresh.
- [x] Test new and saved cards, corrected CNICs, mixed teams and slow connections.
- [x] Obtain approval and merge.

### 7 · Mobile layout and end-to-end checks

- [x] Reduce excess spacing and repeated instructions on registration screens only.
- [x] Keep labels, errors and actions visible with the mobile keyboard open. Focus the first invalid field.
- [x] Test narrow phones and desktop for overflow, unnecessary scrolling and keyboard navigation.
- [x] Walk through solo and team registration, Back, refresh, discounts, receipt upload and submission.
- [x] Obtain approval and merge.

### Modules 4–7 · HTTPS test-site update

- [x] Build the merged frontend and run registration, mail and Quiz upgrade checks locally.
- [x] Verify HTTPS routing, private admin and shared settings in the local release stack.
- [x] Submit synthetic entries through the browser with a disposable database.
- [x] Package the tested source and document the test-only rollout and rollback.
- [x] Obtain approval before merging and updating the test site.
- [x] Back up the isolated database and receipts, then apply migration 020 and update the test containers.
- [x] Verify existing entries, Quiz limits, dummy payment details and SSH-only admin over the test deployment.

### 8 · Registration fields and payment summary

- [x] Add field examples, selection prompts and a receipt hint. Use the current total as the amount example.
- [x] Remove the test transfer message and payment contact while keeping real instructions.
- [x] Show status, amounts and help without boxes. Preserve payment warnings.
- [x] Set the registration support address to pucon@pucit.edu.pk.
- [x] Verify mobile and desktop registration, validation, discounts and saved cards.
- [x] Format CNICs automatically and show remaining CNIC and phone digits as Xs.
- [x] Verify typing, editing, pasting and restoring partial numbers on mobile and desktop.
- [x] Limit local phone input to 11 digits while allowing full +92 numbers.
- [x] Keep the fee visible during edits and clear rejected discounts without losing newer input.
- [x] Obtain approval, merge and update the HTTPS test site.

### 9 · Repeat participation

- [x] Enforce participation and team name rules on registration and admin corrections.
- [x] Expose the audited repeat switch on every module and explain the rules to participants.
- [x] Test overlaps, repeated team names, solo entries, cancellation, concurrent requests and settings locks.
- [x] Obtain approval before merge and test deployment.
- [ ] Verify migration 021, existing data and the deployed HTTPS test services.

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
