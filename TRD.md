# PUCON technical runbook

The Node build outputs static pages. FastAPI uses PostgreSQL 17 and a private receipt volume. Docker installs pinned Python dependencies with uv. The organizer dashboard runs separately with restricted database access and a read-only receipt mount in production.

## Registration update

- Use one centered responsive grid. Keep the receipt preview inside its uploader and retain client resizing and server validation. Omit the ID from the success screen only. Preserve the API response, email and admin references.
- Migration 018 adds `allow_non_students`. Set it true for existing modules without semester bounds and false for bounded modules. Expose it through public module availability and admin settings. Audit changes and lock the rule while pending or confirmed entries exist. Validate new and saved participants, restored drafts, submissions and roster corrections against the same rules.
- Migration 019 adds `maze-solver` and `innovate-and-pitch` closed with non-students disabled and fees and team sizes unset. Derive website counts from the catalog.
- Migration 020 changes Quiz Competition from 3–3 to 1–3 only when the original limits still apply. The captain counts toward the total. Existing entries and custom limits stay intact.
- Migration 021 checks active membership and normalized names for identical rosters under the module lock on submission and roster correction. Existing entries remain intact. The audited repeat switch defaults off and cannot be switched off while active entries overlap.

### HTTPS test update for Modules 4–7

1. Package reviewed source with `git archive --format=tar.gz -o /tmp/pucon-test.tar.gz c645789`. Check its checksum before and after transfer. Use only Compose project `pucon-registration-test`. The production deploy script targets a different installation.
2. After approval, identify the existing test Compose files, env, volumes, HTTPS host and image tags. Stop if any are shared with production. Record current Quiz limits and entry and receipt counts. Keep the old images and release available.
3. Build the new frontend with the existing test HTTPS host and rebuild the API with migration 020. Pause test writes, take and verify a paired PostgreSQL dump and receipt archive, and retain the matching test keys privately.
4. Run `python -m migrate` with the test migration role. Confirm `020_quiz_team_size` in `schema_migrations`. Start the updated test services on the existing volumes. Leave the shared gateway, production and mail settings untouched.
5. Compare counts and limits before opening test access. Verify the HTTPS registration flow, dummy payment instructions, receipt access and SSH-only admin on loopback port 18765.
6. If verification fails, keep writes paused and restore the previous images. For a data rollback, restore the paired snapshot into separate test volumes and verify before switching. Preserve any post-update entries for reconciliation.

## Local development

Run these commands from `website/`. Use Docker Compose with support for the `!reset` merge tag.

```bash
docker compose up -d --build --wait
docker compose exec api python -m migrate
npm run build:local
npm run preview:local
```

Open http://127.0.0.1:4173/. The API health check is http://127.0.0.1:8000/health. `docker compose down` keeps local data.

Run `./scripts/start-local.sh` for both apps on the same fixture database. The script builds the preview, applies migrations, and prints a one-time admin link. Copy that link into your browser. To get another link while both apps are running, run `./scripts/start-local.sh --admin-link`. Admin can open stored receipts from the shared read-only volume.

Open http://127.0.0.1:4173/registration/, select Quiz Competition and use synthetic ID `00000-0000000-1` for the captain. Enter the participants required by the configured team size and add a test receipt. A refresh restores entered details and asks for the receipt again.

Press Ctrl+C and rerun the script to restart both apps with the same data. Cancel a fake registration before permanently deleting it. Deletion removes its payment and roster, retains audit events and participant cards, and queues its receipt for the API to remove.

### Local admin

```bash
local_admin_db() { docker compose -f compose.yaml -f compose.admin-tunnel.yaml "$@"; }
local_admin_db up -d --build --wait
local_admin_db exec api python -m migrate
local_admin_db exec db psql -v ON_ERROR_STOP=1 -U pucon -d pucon \
  -c 'ALTER ROLE pucon_admin LOGIN' -c '\password pucon_admin'
uv run --no-project --with-requirements admin/requirements.txt python admin/local_admin.py --db-port 55432
```

Unlock the OS keychain and enter the admin database password at first launch. Admin opens on Analytics. Use Registrations to confirm eligible payments, open receipts, review an entry or export filtered results. Search for CNICs using the full number in Registrations. The host-only admin needs the same `PUCON_CARD_DIGEST_KEY` as the API for CNIC search. Use the Participants tab for card edits and registration history. Modules, Discount codes and Audit each have their own page. Use `--replace-password` to change a stored password.

## Production deploy on fydp

Production releases run as the Compose project `pucon-production` under `~/Documents/pucon-27`. Create `shared/.env.production` on fydp from [the production example](deploy/production.env.example) and set its mode to 600. Keep the original card keys and database passwords in that file. The app derives its admin password mount from it. Deployment sends committed source from local `master` over SSH.

With `PUCON_API_HOST` empty, the first install binds the static preview to port 18080 by default. Allow incoming traffic to the chosen preview port if it is needed from another machine. The first install checks the port and initial volumes.

```bash
./scripts/deploy-production.sh --initialize
./scripts/deploy-production.sh
```

Use the first command once, or to resume a failed first install before a release has been marked current. Use the second for upgrades. Upgrades build images, save a paired pre-deploy backup, apply pending migrations using the PostgreSQL owner, and verify the site before switching `current`. If health checks fail, use the printed backup ID and inspect the release. A failed database migration can leave earlier migrations applied, so recover deliberately before reopening registration.

### Standalone server gateway

The `server-gateway` Compose project's `caddy` service imports [pucon.Caddyfile](deploy/pucon.Caddyfile) and routes `pucon.pucit.edu.pk` to `pucon-frontend:8080` and `pucon-api:8000` over the existing external `pucon-proxy` network. Follow the shared cutover runbook for the live migration, site import, and gateway reload.

For HTTPS, set `PUCON_API_HOST=pucon.pucit.edu.pk`, `PUCON_PROXY_NETWORK=pucon-proxy`, and `PUCON_TRUSTED_PROXY_IP` to Caddy's address on that network. The [README](readme.md#preview-and-https) has the inspection commands. Before building or pausing services, an HTTPS deploy verifies that one gateway Caddy is running and its address on the bridge matches the trusted IP. It then manages only the PUCON project. The HTTPS release removes PUCON's preview listener on port 18080.

For admin, forward the loopback port over SSH. With the default 8765, run `ssh -N -L 127.0.0.1:8765:127.0.0.1:8765 ibarheem@fydp.pucit.edu.pk`. From the server, issue a link with `~/Documents/pucon-27/current/scripts/production-db.sh admin-link`. Open it within five minutes.

### Captain email

Set these values in the server's private `shared/.env.production`. Add the Gmail app password and a distinct random mail database password directly on fydp. The deploy script mounts both passwords as files only in the mail worker.

```dotenv
PUCON_MAIL_ENABLED=false
PUCON_MAIL_DB_PASSWORD=
PUCON_SMTP_HOST=smtp.gmail.com
PUCON_SMTP_PORT=465
PUCON_SMTP_FROM_EMAIL=ibraheemkureshi@gmail.com
PUCON_SMTP_FROM_NAME=PUCON
PUCON_SMTP_PASSWORD=
```

From `~/Documents/pucon-27/current`, run `./scripts/production-db.sh test-mail ORGANIZER_EMAIL` and check the inbox. Set `PUCON_MAIL_ENABLED=true` and run `./scripts/production-db.sh resume-mail` to start the worker. Rotate the app password by editing the env file, sending another test, and running `resume-mail` again.

In the admin registration page, expand **Captain emails**. A pending entry offers **Send payment rejection email**. Failed messages can be retried, and **Accepted by SMTP** means the mail server accepted the message.

### Backup and restore on fydp

```bash
cd ~/Documents/pucon-27/current
./scripts/production-db.sh install-cron
./scripts/production-db.sh backup
./scripts/production-db.sh list
./scripts/production-db.sh logs
./scripts/production-db.sh status
./scripts/production-db.sh restore BACKUP_ID
./scripts/production-db.sh promote RESTORE_ID
```

Cron checks Pakistan time and takes one successful paired backup during the 03:00 hour. PostgreSQL and receipts are captured while the API, admin and mail worker are paused. Completed backups older than 168 hours are pruned after a successful backup. `list` shows backup IDs and `logs` shows the recent private maintenance log.

`restore` validates and restores the archive into separate volumes. `promote` requires typing `PROMOTE`, backs up the current data, and checks the restored pair before marking it active. The previous volumes stay available and the pre-promotion backup can be restored with the same commands. Keep the original production env available for any recovery.

After promotion the mail worker stays paused. Previously queued messages show **Review after restore**. Check the sender mailbox before retrying individual messages, then run `./scripts/production-db.sh resume-mail` when ready. SMTP acceptance and the database update are separate, so an interruption between them can also leave a message eligible for retry.

## Checks

- Frontend: `PUCON_API_ORIGIN=https://pucon.fixture.invalid npm run build && npm test`.
- Backend: `python3 -m unittest discover -s backend`. Admin: `uv run --no-project --with-requirements admin/requirements.txt python -m unittest discover -s admin`.
- Docker: `./scripts/check-registrations.sh` exercises registration and a local TLS inbox. `./scripts/check-production.sh` exercises Caddy HTTPS, registration, reporting and admin. `./scripts/check-production-operations.sh` exercises upgrades, paired restore and the mail hold.
- Dependencies: update the backend pins with `uv pip compile --python-version 3.13 --python-platform linux backend/requirements.in -o backend/requirements.txt`, then rebuild and retest.
