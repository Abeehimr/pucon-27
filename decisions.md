# PUCON decisions

Get organizer approval before adopting a new product, technical, schema or operational decision. Record its ID, status, affected workstream and outcome here.

- D-001 · Approved. Use independent V2 workstreams where their interfaces allow.
- D-002 · Approved. Account-free registration with the first participant as captain. D-014 supersedes masking.
- D-003 · Approved. Fixed fee, larger of captain’s FCIT or code savings, manual transfer and receipt.
- D-004 · Approved. Configurable rules and capacity, Quiz teams of three, Junior CP semesters 1–4, and no drafts or slot holds.
- D-005 · Superseded. Google admin sign-in replaced by D-019. Offline reversal follow-up remains. Full-CNIC export deferred by D-025.
- D-006 · Superseded hosting. Original Pages, Workers and Supabase plan replaced by D-009 and D-022. Organization SMTP on port 465 remains planned.
- D-007 · Approved with D-010 timing. Submission email to captain, confirmation email to all participants, and delivery retries. Payment gateway, participant status and additional roles belong to V3.
- D-008 · Approved. Separate module branches, incremental commits, test handoff, and organizer approval before merge.
- D-009 · Approved. Docker Compose, local and test PostgreSQL, and private receipt storage. D-022 supersedes Pages hosting.
- D-010 · Approved. V2 saves registrations and confirms payments. Email delivery and verification move to V3-D.
- D-011 · Approved. Python 3.13 and PostgreSQL 17. Runtime checks are a module review gate.
- D-012 · Approved. uv for backend dependencies and image installation.
- D-013 · Approved. Versioned rules and read-only availability API. Team-size range required to open. Cap and deadline optional.
- D-014 · Approved. During open registration, a matching CNIC or B-form number returns full read-only card details in the real form. New cards need no email verification. Storage protection and rate limits apply.
- D-015 · Approved. Semesters 1–8 and nonstudent status. Junior CP remains restricted to semesters 1–4.
- D-016 · Approved. Live pricing in the registration form. Invalid codes clear with an error. Bills stay positive.
- D-017 · Approved. Preview and validate transfer receipts before storing them on final submission.
- D-018 · Approved. One active captain entry per module, with teammate participation elsewhere allowed. Amount mismatches stay pending and flagged.
- D-019 · Approved. Restricted public database role and private admin with keychain and one-time browser links. D-023 supersedes the proposed production database tunnel.
- D-020 · Approved. Positive fee and team sizes before opening. Active entries lock roster rules. Disable and replace codes to change their value.
- D-021 · Superseded port arrangement. Docker server deployment preserves the existing app on port 80. D-022 and D-026 route the API through Caddy.
- D-022 · Approved. Run frontend and API in Docker under one HTTPS hostname through the existing Caddy server.
- D-023 · Approved. Run private admin in Docker with an SSH HTTP tunnel, a mounted database secret and read-only receipts. Keep local keychain launch.
- D-024 · Approved. Correct participant details but keep CNIC, original bill and original receipt. Flag ineligible rosters. Resolve payment flags before confirmation and audit reasons for cancellation or reversal.
- D-025 · Approved. Share filters across list, analytics and one-row-per-registration CSV. Defer full-CNIC export.
- D-026 · Approved. Review deployment branch before server changes. Caddy alone shares the public services’ proxy network. Hostname to be confirmed.
- D-027 · Approved. Consolidate Docker configuration, retire Pages files and unused website assets, and keep concise requirements, runbook, checklist, decision and schema records.

- D-028 · Approved. Use focused public registration steps and separate admin pages. Restore public form inputs and progress in the same tab, recheck saved cards and pricing, and ask for receipt reselection. Require a team name whenever the module allows teams.
- D-029 · Approved. Keep cancellation and audit history, allow permanent deletion of cancelled registrations, apply bulk confirmation to eligible entries, and include exact CNIC matching in private registration search.
- D-030 · Approved. Prepare the release for local review before promoting to `master` or deploying. Start with an empty PostgreSQL database on fydp under `~/Documents/pucon-27`. Keep credentials in the production env. Serve the site on configurable port 18080 with registration closed until the hostname is ready. HTTPS now uses the standalone `server-gateway` project's `caddy` service and its imported PUCON site file.
- D-031 · Approved. Back up PostgreSQL and receipts daily at 03:00 Pakistan time and retain seven days. Provide one server script for backup, restore, status and private logs.
- D-032 · Approved. Supersedes D-007 email recipients. Send registration and payment confirmation notices to the captain. Allow a manual rejection email that directs the captain to support and leaves the entry pending. Use `ibraheemkureshi@gmail.com` initially with a configurable sender name and the app password in the private production env.
- D-033 · Approved. Quiz Competition uses the team-size bounds saved in admin, superseding the fixed three-person rule in D-004.
- D-034 · Approved. Junior Competitive Programming uses the optional semester bounds saved in admin, superseding the fixed semester range in D-004 and D-015.
- D-035 · Approved. Each module can allow non-students independently of its student semester limits. Pending or confirmed entries lock this setting. Preserve existing eligibility when upgrading.
- D-036 · Approved. Add Maze Solver to Robotics and Innovate and Pitch to Creative. Start both closed, students only, with fees and team sizes unset.
- D-037 · Approved. Quiz Competition defaults to 1–3 participants including the captain. A team name is required even for one participant. D-033 still allows organizers to configure the range when there are no active entries.
- D-038 · Approved. Supersede D-018 participation limits. Default to one active entry per participant per module. Any module may allow shared members, identical rosters and repeat captains. Block disabling while active entries overlap. Only the same active roster in the same module needs a different name, ignoring participant order, captain, case and extra whitespace. Different rosters may share names. Solo-only entries stay unnamed. Cancelled entries do not count.
- D-039 · Approved. Search basics: canonical production URL, per-page descriptions, sitemap, robots rules, social preview tags and `WebSite` and `Organization` structured data. Add `Event` data once the date is confirmed.
- D-040 · Approved. Publish the organizers' rulebook text, including module head names and email addresses, on 16 module pages and use its module names. URLs stay. AI/ML Hackathon has no development submission limit and its top teams advance as finalists. Data Analytics, Capture The Flag and Reel Deal stay pending.
