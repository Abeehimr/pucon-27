# PUCON ’27

Run local commands from `website/` in Bash. Install Docker with Compose v2.24.4+, Node.js with npm, Python 3.13+ and uv.

[Architecture and network diagrams](docs/architecture.md) · [Script flows and reference](docs/scripts.md)

## Local development

```bash
./scripts/start-local.sh                 # Build, migrate, seed and start both apps
```

[Website](http://127.0.0.1:4173/) · [Registration](http://127.0.0.1:4173/registration/) · [API health](http://127.0.0.1:8000/health)

Open the printed admin link once within five minutes. Use synthetic data only.
Try Quiz Competition with captain CNIC `00000-0000000-1`, code `SAVE200` and a JPG, PNG or WebP receipt under 1 MB.

```bash
# Second terminal
./scripts/start-local.sh --admin-link    # Fresh login link
npm run build:local                      # Rebuild after frontend edits, then refresh

# Local database and logs
local_stack() {
  docker compose --env-file scripts/fixtures.env -p pucon-cards-test -f compose.yaml --profile local-admin "$@"
}
local_stack ps
local_stack logs --tail 100 api admin db
local_stack exec api python -m migrate
local_stack exec db psql -U pucon -d pucon_cards_test
```

Exit psql with `\q`. Press Ctrl+C in the first terminal to stop the website and admin. Rerun `./scripts/start-local.sh` to restart.

```bash
local_stack down                         # Stop everything, keep local data
```

For standalone admin and database tunnel commands, see [local admin](TRD.md#local-admin).

## Frontend only

Choose one preview on port 4173. Stop it with Ctrl+C.

```bash
npm run build:local && npm run preview:local  # Uses the local API on port 8000
npm run build && npm run preview              # Static site, registration closed, all interfaces
```

## Checks

```bash
PUCON_API_ORIGIN=https://pucon.fixture.invalid npm run build && npm test
uv run --no-project --with-requirements backend/requirements.txt python -m unittest discover -s backend
uv run --no-project --with-requirements admin/requirements.txt python -m unittest discover -s admin

# Docker integration tests require OpenSSL and curl.
./scripts/check-docker.sh
./scripts/check-participant-cards.sh
./scripts/check-module-settings.sh
./scripts/check-receipts.sh
./scripts/check-registrations.sh
./scripts/check-local-admin.sh
./scripts/check-production.sh
./scripts/check-production-operations.sh
```

After editing `backend/requirements.in`, refresh the pins and rerun the checks.

```bash
uv pip compile --python-version 3.13 --python-platform linux backend/requirements.in -o backend/requirements.txt
```

## Deploy from local master

Use a clean, reviewed `master` checkout and SSH key access. The server needs Docker Compose, Python 3, curl, flock and cron.

### First install only

```bash
# Local. Verify the SSH host key on first connection.
ssh ibarheem@fydp.pucit.edu.pk 'install -d -m 700 ~/Documents/pucon-27/shared'
ssh ibarheem@fydp.pucit.edu.pk 'umask 077; set -C; cat > ~/Documents/pucon-27/shared/.env.production' < deploy/production.env.example
ssh -t ibarheem@fydp.pucit.edu.pk 'nano ~/Documents/pucon-27/shared/.env.production'
```

In the [environment file](deploy/production.env.example), leave `PUCON_API_HOST` empty and mail disabled. Set distinct database passwords (16+ characters), both card keys (32+ each), payment instructions, support contact and applicable FCIT domains. Keep the original credentials and keys private for recovery.

```bash
# Local. Use once or to resume an incomplete first install.
./scripts/deploy-production.sh --initialize
```

### Updates

```bash
# Local. Backs up the database and receipts, applies migrations and checks the release.
./scripts/deploy-production.sh
```

### Server commands

```bash
# Local
ssh ibarheem@fydp.pucit.edu.pk
```

```bash
# Server
cd ~/Documents/pucon-27/current
./scripts/production-db.sh status
grep '^PUCON_API_HOST=' runtime.env
docker ps -a --filter label=com.docker.compose.project=pucon-production
docker logs --tail 100 pucon-production-api-1    # Or admin, frontend, db
```

Start each server section below in `~/Documents/pucon-27/current`. Run `cd ~/Documents/pucon-27/current` again after a deploy.

## Preview and HTTPS

**Empty API host means static preview.** Registration stays closed. For SSL errors on port 18080, use this local tunnel and open [HTTP preview](http://127.0.0.1:18081/).

```bash
ssh -N -L 127.0.0.1:18081:127.0.0.1:18080 ibarheem@fydp.pucit.edu.pk
```

**Server, once.** Confirm the subnet is free before creating the bridge.

```bash
install -d -m 755 ~/.config/caddy/sites-enabled
docker network create --subnet 172.29.240.0/24 pucon-proxy
```

**Local, once.** Apply the [Caddy patch](deploy/foasis-caddy.patch) in the separate FOASIS checkout, then deploy FOASIS. Recreating Caddy briefly interrupts both sites.

```bash
git -C ../../CODES/FYP-Collaboration-Platform apply --check "$PWD/deploy/foasis-caddy.patch" &&
  git -C ../../CODES/FYP-Collaboration-Platform apply "$PWD/deploy/foasis-caddy.patch"
```

**Server.** Wait for `pucon.pucit.edu.pk` to resolve to this server.

```bash
install -m 644 deploy/pucon.Caddyfile ~/.config/caddy/sites-enabled/pucon.caddy
caddy=$(docker ps -q --filter label=com.docker.compose.project=foasis --filter label=com.docker.compose.service=caddy)
docker exec "$caddy" caddy validate --config /etc/caddy/Caddyfile &&
  docker exec "$caddy" caddy reload --config /etc/caddy/Caddyfile
nano ../shared/.env.production
```

```dotenv
PUCON_API_HOST=pucon.pucit.edu.pk
PUCON_PROXY_NETWORK=pucon-proxy
PUCON_TRUSTED_PROXY_IP=172.29.240.2
```

**Local.** Redeploy and check both sites before opening registration.

```bash
./scripts/deploy-production.sh
curl -fsS https://pucon.pucit.edu.pk/api/modules
curl -fsS https://fydp.pucit.edu.pk/ -o /dev/null
```

## Production admin

```bash
# Local. Stop local admin first and keep this tunnel running.
ssh -N -L 127.0.0.1:8765:127.0.0.1:8765 ibarheem@fydp.pucit.edu.pk
```

```bash
# Server. Open the link once within five minutes. Rerun for a fresh link.
./scripts/production-db.sh admin-link
```

- **Modules** → set team sizes and a positive fee → check deadline and capacity → enable **Open registration** → save. Verify [registration](https://pucon.pucit.edu.pk/registration/).
- **Registrations** → review receipts, confirm payments, export or cancel. Permanent deletion requires cancellation first.
- **Participants** → search by full CNIC, edit a card or view registration history.

## Captain email · server

In `../shared/.env.production`, set `PUCON_SUPPORT_CONTACT`, a distinct `PUCON_MAIL_DB_PASSWORD` (16+ characters), `PUCON_SMTP_FROM_EMAIL`, `PUCON_SMTP_FROM_NAME` and a Gmail app password in `PUCON_SMTP_PASSWORD`. Use `smtp.gmail.com` on port `465`.

```bash
nano ../shared/.env.production
./scripts/production-db.sh test-mail ORGANIZER_EMAIL
# After delivery, set PUCON_MAIL_ENABLED=true
nano ../shared/.env.production
./scripts/production-db.sh resume-mail
docker logs --tail 100 pucon-production-mail-1
```

Submission and confirmation emails are automatic. Use **Registrations → Captain emails** for manual rejection or retries. Rejection leaves the registration pending.

## Backups and recovery · server

Daily at 03:00 Pakistan time, retained for seven days. Backups briefly pause writes to capture PostgreSQL and receipts together.

```bash
./scripts/production-db.sh install-cron    # Once
./scripts/production-db.sh backup
./scripts/production-db.sh list
./scripts/production-db.sh status
./scripts/production-db.sh logs
./scripts/production-db.sh restore BACKUP_ID   # Stage separately and print RESTORE_ID
```

**Promotion replaces the live data with the staged copy.** Verify the restore ID before typing `PROMOTE`.

```bash
./scripts/production-db.sh promote RESTORE_ID
```

Mail stays paused. Check the sender mailbox and review restored messages in admin before running `./scripts/production-db.sh resume-mail`.

[Technical runbook](TRD.md) · [Schema](schema.md) · [Requirements](PRD.md) · [Decisions](decisions.md) · [Tasks](todo.md)
