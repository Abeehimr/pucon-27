# PUCON technical runbook

The Node build outputs static pages. FastAPI uses PostgreSQL 17 and a private receipt volume. Docker installs pinned Python dependencies with uv. The organizer dashboard runs separately with restricted database access and a read-only receipt mount in production.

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

### Connect the existing FOASIS Caddy

Use [the FOASIS patch](deploy/foasis-caddy.patch) in the separate FYP repository. It gives the tracked Caddyfile a persistent site import, mounts that directory in production, adds a dedicated bridge, and updates its config check. Create the server directory outside both release trees and prepare the bridge before the first FOASIS release carrying the patch.

```bash
install -d -m 755 "$HOME/.config/caddy/sites-enabled"
docker network create --subnet 172.29.240.0/24 pucon-proxy
```

Check first that this subnet and address are available. The patch places FOASIS Caddy at `172.29.240.2` and preserves its existing network and TLS volumes. Recreating Caddy during a FOASIS deploy can briefly interrupt both sites. The patch leaves the dev stack on its existing local network.

When `pucon.pucit.edu.pk` resolves to fydp, copy [pucon.Caddyfile](deploy/pucon.Caddyfile) to `~/.config/caddy/sites-enabled/pucon.caddy`. Set `PUCON_API_HOST=pucon.pucit.edu.pk`, `PUCON_PROXY_NETWORK=pucon-proxy`, and `PUCON_TRUSTED_PROXY_IP=172.29.240.2` in the production env. Validate and reload FOASIS Caddy from its full Caddyfile using the FOASIS runbook. Redeploy PUCON, which removes the preview listener and uses the shared Docker bridge. Check both HTTPS hostnames before opening registrations. FOASIS uses the TLS challenge on port 443 and keeps port 80 closed.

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
