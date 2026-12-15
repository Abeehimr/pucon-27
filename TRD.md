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

For browser testing with synthetic cards, use a separate Compose project:

```bash
fixtures() { docker compose --env-file scripts/fixtures.env -p pucon-cards-test "$@"; }
fixtures up -d --build --wait
fixtures exec api python -m migrate
fixtures exec -T api python - < scripts/seed-participant-cards.py
```

Use the preview above, open Registration and select Quiz Competition. Look up synthetic ID `00000-0000000-1` for the saved captain and use unused synthetic IDs for two teammates. Enter one participant per screen, continue past the optional discount and submit a synthetic image receipt. Expect a pending entry with an ID. Reload on an unfinished step to verify that the form restores and asks you to reselect the receipt. Stop the regular development stack first if it occupies port 8000. Run `fixtures down` when finished.

### Local admin

```bash
local_admin_db() { docker compose -f compose.yaml -f compose.admin-tunnel.yaml "$@"; }
local_admin_db up -d --build --wait
local_admin_db exec api python -m migrate
local_admin_db exec db psql -v ON_ERROR_STOP=1 -U pucon -d pucon \
  -c 'ALTER ROLE pucon_admin LOGIN' -c '\password pucon_admin'
uv run --no-project --with-requirements admin/requirements.txt python admin/local_admin.py --db-port 55432
```

Unlock the OS keychain and enter the admin database password at first launch. Admin opens on Analytics. Use Registrations to review an entry or export filtered results. Modules, Discount codes and Audit each have their own page. Use `--replace-password` to change a stored password.

## Deploy PUCON on the Docker server with Caddy

1. Create a dedicated Docker network and add the existing Caddy container to it with a fixed IP. Keep its current networks, sites and ports. PUCON routes to `pucon-frontend:8080` and `pucon-api:8000`.
2. Copy [deploy/production.env.example](deploy/production.env.example) to `.env.production` and run `chmod 600 .env.production`. Fill in the hostname, tags, proxy network and exact Caddy IP, runtime secrets, FCIT domains, transfer instructions and support contact. Use a separate admin password file readable by container UID 10001. Rebuild the frontend if the hostname changes.
3. Build, start PostgreSQL and migrate using the owner credentials.

```bash
prod() { docker compose --env-file .env.production -f compose.yaml -f compose.prod.yaml "$@"; }
prod config --quiet
prod build --pull frontend api admin
prod up -d --wait db
prod run --rm --no-deps api python -m migrate --owner pucon
```

On first install, open `prod exec db psql -v ON_ERROR_STOP=1 -U pucon -d pucon`. Run `ALTER ROLE pucon_public LOGIN;` and `ALTER ROLE pucon_admin LOGIN;`. Set each role’s distinct password with `\password pucon_public` and `\password pucon_admin`, matching the API credential and admin secret file. Then run `prod up -d --no-build --wait`.

4. Set DNS, import [deploy/pucon.Caddyfile](deploy/pucon.Caddyfile) into the existing Caddy configuration, and set `PUCON_SITE_ADDRESS` in Caddy to the hostname. Validate the full configuration before reloading. Verify HTTPS, the existing app, public routes, closed registration and shared admin settings.

### Production admin

From your computer, run `ssh -N -L 127.0.0.1:8765:127.0.0.1:8765 <ssh-user>@<server>`. On the server, run `prod exec admin python local_admin.py --launch-link` and open the printed link within five minutes. If changing ports, use the configured port on both ends of the forward. Keep admin off Caddy and PostgreSQL off host ports.

### Backup and rollback

Pause writes and back up the database with `pg_dump -Fc`, the receipts with their permissions, and the card keys. Verify restoration in an isolated stack before production upgrades. Record previous image tags and Caddy configuration. To roll back compatible changes, restore those tags and use `prod up -d --no-build --wait`. For incompatible migrations, restore the paired database and receipts separately and verify before switching traffic.

## Checks

- Frontend: `PUCON_API_ORIGIN=https://pucon.fixture.invalid npm run build && npm test`.
- Backend: `python3 -m unittest discover -s backend`. Admin: `uv run --no-project --with-requirements admin/requirements.txt python -m unittest discover -s admin`.
- Docker: `./scripts/check-production.sh` exercises Caddy HTTPS, registration, reporting and admin. The other `scripts/check-*.sh` commands run component checks with disposable databases and volumes.
- Dependencies: update the backend pins with `uv pip compile --python-version 3.13 --python-platform linux backend/requirements.in -o backend/requirements.txt`, then rebuild and retest.
