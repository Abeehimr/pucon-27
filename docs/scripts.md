# PUCON scripts

Use this guide to see which scripts call each other and why. The [README](../readme.md) has the commands to run. See the [network diagrams](architecture.md) for the containers involved.

## Start locally

```mermaid
flowchart LR
  Start["start-local.sh"] --> Containers["Start PostgreSQL and API with Compose"]
  Containers --> Migrate["Apply pending SQL migrations"]
  Migrate --> Seed["Seed example data if participant cards are empty"]
  Seed --> Admin["Set a local admin DB password and start admin"]
  Admin --> Build["Build the site in dist-local"]
  Build --> Serve["Print a one-use admin link and serve the site on 4173"]
```

`start-local.sh --admin-link` issues a fresh link while admin is running. Ctrl+C stops the frontend server and admin. The API and database stay up until the Compose project is stopped.

## Deploy to fydp

```mermaid
flowchart TD
  Laptop["deploy-production.sh on a clean local master"] --> SSH["Archive committed code and send it to fydp over SSH"]
  SSH --> Release["Check archive checksum and extract releases/RELEASE_ID"]
  Release --> Apply["production-db.sh apply-release"]
  Apply -->|HTTPS only| Gateway["Verify server-gateway/caddy IP on pucon-proxy"]
  Apply -->|Preview| Build["Build PUCON images"]
  Gateway -->|Pass| Build
  Gateway -->|Fail| Abort["Stop before touching the active release"]
  Build --> Mode{"First install?"}
  Mode -->|Yes| First["Start fresh preview DB, migrate and set up database roles"]
  Mode -->|No| Backup["Back up the active database and receipt volumes together"]
  Backup --> Upgrade["Apply pending migrations on the same database"]
  First --> Health["Start frontend, API and admin and check the release"]
  Upgrade --> Health
  Health -->|Pass| Current["Record active volumes and point current at the verified release"]
  Health -->|Fail| Stop["Stop API and admin and report the backup ID if available"]
  Current --> Mail["Start mail if enabled and delivery is unpaused"]
```

The server keeps secrets in `shared/.env.production` and release files in `releases/`. Each release records its image tags and routing settings in `runtime.env`. The app's data lives in the selected Docker volumes. An upgrade changes the code and images while keeping the database and receipt pair. A failed release check leaves `current` on the previous release if one exists. Migrations may already have run. The gateway lifecycle is managed through the shared cutover runbook.

## Back up and restore

```mermaid
flowchart TD
  Cron["Cron calls scheduled every five minutes"] -->|03:00 hour in Pakistan and backup still due| Backup["Shared backup routine"]
  Manual["Manual backup or pre-deploy backup"] --> Backup
  Backup --> Pause["Pause running API, admin and mail writers"]
  Pause --> Pair["Dump PostgreSQL and archive the receipt volume"]
  Pair --> Verify["Check receipt references and save checksums"]
  Verify --> Publish["Publish backup and prune backups older than seven days"]
  Publish -->|Operator chooses this backup| Restore["restore BACKUP_ID validates and stages separate volumes"]
  Restore --> Promote["promote RESTORE_ID takes a safety backup and tries the staged pair"]
  Promote -->|Health checks pass| Live["Activate restored pair and keep email paused for review"]
  Promote -->|Health checks fail| Previous["Restart with the previous volume pair"]
```

The scheduled job runs the same backup logic and records a successful day. A normal backup resumes the services it paused. An upgrade or promotion takes over the restart. The database contains receipt references and the volume contains the images, so they are backed up and restored together. Staging verifies a copy before promotion switches production. Restore also needs the original settings and card keys in the private production environment file.

## Operator scripts

| Script | Where | What it does and why |
| --- | --- | --- |
| [start-local.sh](../scripts/start-local.sh) | Laptop | Starts both apps on one fixture database so organizers and visitors can test the same state. |
| [deploy-production.sh](../scripts/deploy-production.sh) | Laptop | Packages a reviewed Git commit and hands it to fydp so the release contains exactly the committed code. |
| [production-db.sh](../scripts/production-db.sh) | fydp | Applies releases, manages paired backups and restores, and handles private admin links and mail setup with the active release's configuration. |
| [seed-participant-cards.py](../scripts/seed-participant-cards.py) | Disposable API container | Opens Quiz Competition and adds a sample card and discount codes so local and automated tests can use fake data. It checks that the database is `pucon_cards_test`. |

### What `production-db.sh` can do

| Command | What it does and why |
| --- | --- |
| `apply-release` | Internal deploy step. Builds and verifies a release before marking it current. |
| `install-cron` and `scheduled` | Installs the backup schedule and attempts one successful backup per day during the 03:00 hour. |
| `backup` | Saves a verified pair of the active database and receipt volume. |
| `list`, `logs`, `status` | Find backup IDs, read maintenance history, and check the current release and latest backup. |
| `restore BACKUP_ID` | Checks an archive and restores it into separate volumes for review. |
| `promote RESTORE_ID` | After operator confirmation, takes a safety backup and switches to the staged pair if checks pass. |
| `admin-link` | Issues a five-minute, one-use dashboard link through the running admin container. |
| `test-mail EMAIL` | Sends one test to the chosen inbox so you can verify the SMTP setup. |
| `resume-mail` | Starts or restarts the mail worker with enabled settings, including after restore review. |

## Checks and fixtures

Run the shell checks locally. They use disposable Docker projects or a temporary deployment directory. The Python helpers run in the fixture containers created by their shell checks.

| Script or fixture | What it does and why |
| --- | --- |
| [check-docker.sh](../scripts/check-docker.sh) | Checks container health, migrations and database persistence so basic startup regressions surface early. |
| [check-module-settings.sh](../scripts/check-module-settings.sh) | Checks module defaults and admin changes so eligibility rules agree with the public API. |
| [check-participant-cards.sh](../scripts/check-participant-cards.sh) | Exercises card lookup, rate limits and price quotes so returning participants and discounts behave as expected. |
| [check-receipts.sh](../scripts/check-receipts.sh) | Checks image validation, private storage and cleanup so uploaded receipts are handled correctly. |
| [check-registrations.sh](../scripts/check-registrations.sh) | Runs registration and mail fixtures so full submission and notification flows are checked together. |
| [check-local-admin.sh](../scripts/check-local-admin.sh) | Checks the private admin role, database permissions and organizer operations against a fixture database. |
| [check-production.sh](../scripts/check-production.sh) | Builds a local production-style stack with Caddy HTTPS to test public routing, admin isolation and shared settings. |
| [check-production-operations.sh](../scripts/check-production-operations.sh) | Simulates deploys, backup failures, restores, retention and scheduled jobs so recovery is exercised before a real release. |
| [test-registration-submission.py](../scripts/test-registration-submission.py) | Sends fixture requests to verify successful submission, safe retries, rollback and capacity under concurrent requests. |
| [test-registration-mail.py](../scripts/test-registration-mail.py) | Uses a local TLS inbox to verify captain-only notifications and retries without a real Gmail account. |
| [test-production-edge.py](../scripts/test-production-edge.py) | Checks Caddy's HTTPS routes, upload limits and trusted client addressing from the fixture. |
| [test-registration-admin.py](../scripts/test-registration-admin.py) | Exercises private login, receipt access, payment review, exports, corrections and audit history in the production fixture. |
| [test-admin-detail.mjs](../scripts/test-admin-detail.mjs) | Runs under `npm test` on the laptop to catch admin UI regressions such as missing actions and broken participant search. |
| [fixtures.env](../scripts/fixtures.env) | Supplies example settings and synthetic credentials to local test projects. |

## Entry points used by the scripts

| Entry point | What it does and why |
| --- | --- |
| [src/build.mjs](../src/build.mjs) | `npm run build:local` builds `dist-local` for development. The frontend image uses `npm run build` to build `dist` for Nginx, with the production API address only in HTTPS mode. |
| [src/check.mjs](../src/check.mjs) | `npm test` checks rendered pages and frontend behavior after a build. |
| [backend/migrate.py](../backend/migrate.py) | `python -m migrate` applies pending SQL files in order and records applied versions. An advisory lock prevents two runners from migrating at the same time. |
| [backend/main.py](../backend/main.py) and [backend/serve_production.py](../backend/serve_production.py) | Start the public FastAPI app. The HTTPS entry point configures which Caddy peer can forward client information. |
| [admin/local_admin.py](../admin/local_admin.py) | Serves the private admin app. Its `--launch-link` mode requests a short-lived link from the running container through a local Unix socket. |
| [backend/mail_worker.py](../backend/mail_worker.py) | Runs in the optional mail container. It processes queued captain emails outside the public and admin requests. |
