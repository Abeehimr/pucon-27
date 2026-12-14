# PUCON ’27 — Technical requirements

## V1 architecture

Generate static HTML using a dependency-free Node build script. Astro was initially planned but the npm registry is inaccessible in this environment. The static generator maintains the same page and content architecture without installation.

- Routes: /, /modules/<stable-slug>/, /highlights/, /timeline/, /registration/.
- Shared page template and a single module collection containing name, slug, introduction and category.
- Shared CSS and brand assets vendored from ../pucon-kit into brand/ for standalone deployment.
- Vendor 20 Figma AI-generated SVG emblems in brand/assets/modules, exported from the editable [PUCON competition emblems file](https://www.figma.com/design/rInMOCusU8yRbGxuIBXHyF). The homepage uses requestAnimationFrame-driven staggered orbits, depth scaling and pointer drift. Orbit emblems are native module links; two separated orbital tracks keep stable angular spacing while emblems drift and scale independently. Tracks extend beyond the hero boundary and accelerate together in response to wheel input and measured scroll velocity, then ease back to normal; hovered or focused emblems ease into a small lag while the others continue moving. The ellipse routes avoid the official logo. The emblem orbit is hidden and skips calculations on narrow screens; every module remains available in the lineup. Only the hero uses WebGL, rendering directly into its canvas without framebuffer copies. The shader animates the original panoramic mesh with Bayer quantization, a three-pixel desktop and four-pixel mobile pitch, throttled to approximately 30/24 FPS. The homepage module and supporting-page cards share a single profile-card template with dark banners with a separate foreground vector emblem and an individual technical line illustration. The 17 module drawings are Figma-generated and exported from the [module banner sheet](https://www.figma.com/design/rInMOCusU8yRbGxuIBXHyF?node-id=5-2). Desktop artwork panels use composited movement of pre-dithered textures only while visible; mobile cards use static brand textures. Lossless WebP assets retain original pixel values while reducing transfer size. The animation loop runs only while the hero intersects the viewport, and geometry is cached until resize. Shared JavaScript implements category filters, section reveals, continuous scroll progress, global pause and reduced-motion handling. The hero opens with a slower staged reveal with a large persistent, pointer-responsive brand mark and wordmark, emblems respond to pointer position with subtle tilt and shadow, and the desktop scroll rail shows the moving section caption, progress percentage and clickable section ticks. Timeline and Registration share the Highlights heading layout with text status labels, unframed technical illustrations and existing hero button styles. Highlights uses a responsive 17-photo comic grid with landscape and tall portrait panels, resized WebP photos and lazy loading. All routes remain static.
- Build command: npm run build. Output: dist/.
- Preview command: npm run preview.

## Static hosting

V1 used Cloudflare Pages. For V2, build the generated `dist/` into a static frontend Docker image on the organizer’s server. Keep directory index handling, the 404 page and restrictive response headers. Configure those headers in Caddy because the legacy Pages `_headers` file does not supply headers in this deployment.

## V2 architecture

- Keep the Node static build and existing public routes in the frontend Docker image. The public form stays at `/registration/`. Run the production admin in its separate private Docker service. Use the local launcher for development. The public API and frontend image contain no admin routes.
- Run the public frontend, FastAPI and PostgreSQL through Docker Compose in production. Run FastAPI and PostgreSQL through Compose in development and tests. Maintain the frontend and API Dockerfiles and Compose configurations in the repository.
- Use a local PostgreSQL container for development and a separate local test stack with synthetic data and isolated volumes. Keep PostgreSQL on the Compose network and bind local API access to loopback. Store receipts in a private volume. The private admin container mounts the receipt volume read-only. The public API exposes no receipt download.
- Run the production API and PostgreSQL on the organizer’s Docker server. Reuse the API image and PostgreSQL version, persist the database and receipt volumes across restarts, and supply production credentials at runtime. The existing app keeps host port 80.
- Restrict public API origins to configured frontend origins. In production, use separate PostgreSQL roles for migrations, the public API and the local organizer. The production admin requires an SSH tunnel and a one-time browser link. It reads its DB password from a mounted secret. The development launcher uses the OS credential store. Keep public API credentials and encryption keys server-side. Keep FCIT domains, payment instructions and support contact in deployment configuration.
- Verify image builds, health checks, database connectivity, private receipt storage and restart persistence in Docker. Verify test resets leave development data intact. Rebuild and retest the image when runtime dependencies change. Use no metered overage services.

## Run the V2-A stack

From the website directory, run `docker compose up --build --wait` and check `curl --fail http://127.0.0.1:8000/health`. Run `docker compose down` to stop it while keeping local data. Set `PUCON_API_PORT` to use a different local port. The development credentials are for the local stack only.

Run `./scripts/check-docker.sh` for the Docker integration checks. The script creates two throwaway Compose projects, uses synthetic markers, and removes their volumes at exit. If a check fails, the script prints PostgreSQL logs and health status before cleanup. It checks the health endpoint, invalid Host rejection, PostgreSQL and receipt persistence, and isolation after a test reset. Run `npm run build && npm test` for the static frontend checks.

The backend uses uv for dependency resolution and installation. From the website directory, update the Linux Python 3.13 pins with `uv pip compile --python-version 3.13 --python-platform linux backend/requirements.in -o backend/requirements.txt`. To upgrade selected packages, pass `--upgrade-package <name>`. Then rebuild the image and rerun the smoke check. Docker installs the pins with `uv pip sync` into `/opt/venv`. Uvicorn runs from that environment. Back up both production volumes before upgrades. PostgreSQL major upgrades and rotation of the password on an initialized database require explicit database operations.

## Deploy PUCON on the Docker server with Caddy

V2-M packages the static frontend in unprivileged Nginx. The production API and frontend expose no host ports. Preserve the existing Caddy container, site configurations, certificates, and port-80 app.

### Configure the server

1. Reserve a free subnet and create a dedicated Docker network. Connect the existing Caddy container persistently via its Compose file, without dropping any of its existing networks. Assign Caddy a fixed IP on this network. PUCON uses the aliases `pucon-frontend:8080` and `pucon-api:8000`. Keep PostgreSQL and admin off the proxy network. [Compose external networks](https://docs.docker.com/compose/how-tos/networking/#use-an-existing-network)
2. Copy `deploy/production.env.example` to the server’s untracked `.env.production` and restrict access with `chmod 600 .env.production`. Set the hostname, release tags, external network name and exact Caddy IP. Fill the database passwords, card keys and admin secret file as documented. The hostname is still to be confirmed. The frontend image embeds that origin at build time, so changing the hostname requires rebuilding it.
3. Mount `deploy/pucon.Caddyfile` in the existing Caddy service and import it from that service’s Caddyfile. Set `PUCON_SITE_ADDRESS` in Caddy to the public hostname without a scheme. The snippet preserves the `/api/*` prefix, applies the upload limits and response headers, and falls back to the frontend for other paths. Do not add a public route for the admin. [Caddy routes](https://caddyserver.com/docs/caddyfile/directives/handle), [request body limits](https://caddyserver.com/docs/caddyfile/directives/request_body), [automatic HTTPS](https://caddyserver.com/docs/automatic-https)
4. Configure DNS for the confirmed PUCON hostname, then run `caddy validate` against the full existing configuration inside the Caddy container before asking it to reload. Check the existing app over HTTPS before and after the reload.

### Build, migrate, and verify

From the website directory on the server, use the approved release checkout:

```bash
run_pucon_compose() {
  docker compose --env-file .env.production -f compose.yaml -f compose.prod.yaml -f compose.admin-server.yaml "$@"
}
run_pucon_compose config --quiet
run_pucon_compose build --pull frontend api admin
run_pucon_compose up -d --wait db
run_pucon_compose run --rm --no-deps api python -m migrate --owner pucon
```

On the first install, use the migration owner in PostgreSQL to set passwords and enable login for `pucon_public` and `pucon_admin` as described in [role setup](#run-the-local-admin-app). Use distinct passwords. Then run `run_pucon_compose up -d --no-build --wait frontend api admin`. Confirm the hostname serves the homepage and `/registration/`, `/api/modules` answers and all modules are closed, and missing paths return 404. Confirm the API and frontend are reachable only through Caddy and that the existing app still works. Access admin through its [SSH tunnel](#deploy-the-private-admin-service).

For an isolated release test, run `./scripts/check-production.sh`. It builds the images and uses a disposable Caddy instance with a fixture hostname and internal CA. It checks routes, upload limits, trusted forwarded client IPs, a synthetic registration through payment confirmation, and an admin change visible through the API. The test creates its own Docker resources and does not use the existing server Caddy configuration.

### Backups and rollback

Before deploying an upgrade, record the current image tags and back up the database, receipt volume, and card keys. Pause PUCON writes while taking the database and receipt snapshots so they agree. Use `pg_dump -Fc` with the migration owner. Preserve receipt ownership and permissions in the volume backup. Verify restoration in an isolated stack before applying production migrations.

Roll back compatible application changes by restoring the previous frontend and API tags and using `up -d --no-build --wait`. If a migration makes the previous app incompatible, restore the paired database and receipt backup to a separate stack and verify it before switching traffic. Keep the previous Caddy configuration available for a validated reload. Do not remove production volumes during rollback.

## How admin changes reach the public site

The admin app writes to the same PostgreSQL database that FastAPI reads. The registration page reads module availability when it loads and requests pricing from FastAPI. Reload an already-open page to see the updated module list. New quotes use current fees and enabled codes, and final submission rechecks them. Existing registrations keep their submitted bills. Settings changes need no frontend rebuild. An admin app connected to the local test database changes test data only.

## Verify V2-B module settings

Run `python3 -m unittest discover -s backend -v` for the roster and availability rules. Run `./scripts/check-module-settings.sh` to build the API image, apply both migrations twice against disposable PostgreSQL, and verify the seeded API and its open and expired states. Expect `Module settings Docker checks passed`. The script removes only its own test project and volumes.

On a running development stack, apply migrations with `docker compose exec api python -m migrate`, then run `curl --fail http://127.0.0.1:8000/api/modules`. On a fresh database the list contains 17 closed modules. Run migrations explicitly against the target database before deploying code that reads the new tables. The availability helper tests capacity using fixture counts. Live capacity measurement is part of V2-F.

## Test participant cards on the registration page

Use the isolated Compose database with synthetic data. From the website directory:

```bash
docker compose -f compose.yaml -f compose.cards-test.yaml up --build -d --wait
docker compose -f compose.yaml -f compose.cards-test.yaml exec api python -m migrate
docker compose -f compose.yaml -f compose.cards-test.yaml exec -T api python - < scripts/seed-participant-cards.py
npm run build:local
npm run preview:local
```

Open [Registration](http://127.0.0.1:4173/registration/?module=quiz-competition). Quiz is the only open module on a fresh fixture database. Look up `00000-0000000-1` for the saved card and `00000-0000000-2` for editable new-card fields. Changing the number or module clears the displayed values. This module does not submit or save registrations. Run `./scripts/check-participant-cards.sh` for the isolated API check, including the closed-module gate and rate limit. Stop the interactive stack with `docker compose -f compose.yaml -f compose.cards-test.yaml down`.

For production, set `PUCON_FRONTEND_ORIGINS` to the exact HTTPS site origin and provision distinct secrets of at least 32 characters for `PUCON_CARD_DIGEST_KEY` and `PUCON_CARD_ENCRYPTION_KEY`. Keep backup copies of the keys separate from the database. Keep them out of the frontend image and logs. Lookup budgets use the server-observed peer address. If deploying behind a reverse proxy, configure trusted forwarding from that proxy before opening registrations so clients receive separate budgets. Build the frontend with `PUCON_API_ORIGIN` set to the public PUCON HTTPS origin. A build without an API origin keeps the closed registration page. The local build serves the same registration route from `dist-local/`.

## Test pricing on the registration page

Use the same isolated stack and [fixture setup](#test-participant-cards-on-the-registration-page). The fixture opens Quiz Competition at **PKR 1,000** and sets a **10% FCIT discount** for `example.invalid`.

- Look up `00000-0000000-1` for the saved captain. Expect **PKR 900**.
- Look up `00000-0000000-2` and enter `captain@other.invalid` for a new captain. Expect **PKR 1,000**. Changing the email to `captain@example.invalid` should show **PKR 900**.
- Apply `SAVE200` for **PKR 800** or `MATCH10` for **PKR 900** with an eligible captain.
- Apply `OFF150`, `TOOMUCH` or an unknown code. The box clears, the error displays, and an eligible captain still owes **PKR 900**.

Run `./scripts/check-participant-cards.sh` for both participant and quote API checks. Use `python3 -m unittest discover -s backend -v` for pricing arithmetic and roster rules. Production FCIT domains go in the backend's `PUCON_FCIT_EMAIL_DOMAINS` setting as a comma-separated list of exact domains. Module fees and codes are organizer settings and have no production fixture values. Quotes are previews. Submission will recalculate and record the final bill in V2-F.

## Test transfer details and receipts

Use the [same registration test stack and fixtures](#test-participant-cards-on-the-registration-page). Look up the synthetic captain `00000-0000000-1` and confirm that **Payment evidence** appears below the bill. Enter a transaction reference, sender and amount paid. Select a readable JPG, PNG or WebP and check that the preview shows the transfer details. Replace or remove the file and confirm the previous preview disappears. Try a PDF or a corrupt image to check the error. Select a larger supported image to check browser resizing below 1 MB.

Run `./scripts/check-receipts.sh` to verify receipt validation and private storage in an isolated Docker stack. It checks that validation retains no files and that a stored test file cannot be downloaded publicly. V2-E does not persist transfer fields or receipts. V2-F will call the storage and cleanup helpers when it saves the final submission. Set the production HTTPS proxy request-body limit for the receipt validation route to 1 MB.

## Test final registration

Use the [same registration test stack and fixtures](#test-participant-cards-on-the-registration-page). Look up the synthetic captain `00000-0000000-1` in Quiz Competition. Give the team a name and add two teammates with unused synthetic IDs such as `00000-0000000-2` and `00000-0000000-3`. Look each up and enter new-card details. Review the PKR 900 bill, enter synthetic transfer details and choose a receipt image. Submit and expect a registration ID, a three-member summary and pending payment status. Use another captain and roster for further manual submissions.

Run `./scripts/check-registrations.sh` for independent Docker checks of replay, duplicate rosters, repeat captains, payment flags, failed-write cleanup and two concurrent requests for the last slot. It creates and removes only a throwaway test stack. The existing module and pricing checks still use their own isolated projects.

Production requires `PUCON_PAYMENT_INSTRUCTIONS` and `PUCON_SUPPORT_CONTACT` before submission. Limit the HTTPS proxy body to 1,250,000 bytes on `/api/registrations`. The backend uses a smaller limit on the receipt part. Treat the database and private receipts as a pair for backups. A lost connection at commit time can leave the outcome unknown. Retrying the same payload and idempotency key resolves a committed entry without a second file. An unreferenced file after an unknown commit needs operator reconciliation against the database before deletion.

## Run the local admin app

Use a PostgreSQL connection on loopback. For development, add the optional port mapping and apply the latest migrations:

```bash
docker compose -f compose.yaml -f compose.admin-tunnel.yaml up --build -d --wait
docker compose -f compose.yaml -f compose.admin-tunnel.yaml exec api python -m migrate
docker compose -f compose.yaml -f compose.admin-tunnel.yaml exec db \
  psql -v ON_ERROR_STOP=1 -U pucon -d pucon \
  -c 'ALTER ROLE pucon_admin LOGIN' -c '\password pucon_admin'
```

Enter the new database password twice when `psql` prompts. On Linux, start and unlock your system Secret Service keychain before launching. Run from the website directory:

```bash
uv run --no-project --with-requirements admin/requirements.txt python admin/local_admin.py --db-port 55432
```

Enter the admin database password when prompted the first time. The app verifies the connection before storing it in the OS keychain. It opens a one-time link or prints it for you to open. Use `--replace-password` to update a stored password and `--no-browser` to print the link without opening it. Lock the session or stop the process when finished.

For production, follow the [release and migration order](#build-migrate-and-verify) and start PostgreSQL before the public API. Give `pucon_public` and `pucon_admin` distinct passwords via `\password` and enable each role with `ALTER ROLE ... LOGIN`. Put only the public role password in the API configuration as `PUCON_PUBLIC_DB_PASSWORD`. Keep owner access for migrations. Do not reuse existing owner or public credentials for the local admin app.

The loopback PostgreSQL overlay in the commands above is for development. In production the admin uses the database over its private Docker network. Connect to the admin HTTP port through SSH.

Run `uv run --no-project --with-requirements admin/requirements.txt python -m unittest discover -s admin -v` for the local session tests. Run `./scripts/check-local-admin.sh` to exercise registration and retry as the restricted public role, verify denied writes and confirm the admin audit permissions in a disposable database. The public role can still access card details through the approved digest lookup and append data through the registration operations. Separating roles limits what it can change.

## Test local module and discount settings

Stop any earlier local admin process and apply the latest migration using the [local admin setup](#run-the-local-admin-app). Launch the app again with uv and open the one-time link.

- Choose a closed module with unset rules. Try opening it without a fee to see the validation error. Set minimum and maximum team sizes, a positive fee in PKR, and open it. The same module should appear in the public registration selector on a reload.
- On a module with active entries, its roster fields are locked. Change the entry fee or cap and save. Existing bills stay unchanged and new quotes use the current price. The capacity display counts pending and confirmed registrations.
- Create a sample code such as `SAVE100` for PKR 100. Apply it to a quote where it beats any FCIT saving. Disable the code and confirm public quotes reject it. Recent audit events should show each settings change.
- Run `./scripts/check-local-admin.sh` for the isolated PostgreSQL and public API checks. Use the local admin unit-test command above to check request validation, authorization and Pakistan-time conversion.

## Deploy the private admin service

After applying migration 009 with the owner role, set the server-only `PUCON_ADMIN_DB_PASSWORD_FILE` to a secret file outside the repository. Put the `pucon_admin` password in that file, and make it readable by the container’s UID 10001. Protect it from other users on the server. Set `PUCON_ADMIN_DB_NAME` if the database name differs from `pucon`. Choose an unused `PUCON_ADMIN_PORT` such as 8765. Use the same host and local forwarding port so the admin’s Host and Origin checks match.

Start the private service on the server:

```bash
docker compose --env-file .env.production -f compose.yaml -f compose.prod.yaml -f compose.admin-server.yaml up -d --build --wait admin
```

From your computer, forward the admin HTTP port over SSH:

```bash
ssh -N -L 127.0.0.1:8765:127.0.0.1:8765 <ssh-user>@<server>
```

In a second SSH session on the server, request a private browser link:

```bash
docker compose --env-file .env.production -f compose.yaml -f compose.prod.yaml -f compose.admin-server.yaml exec admin python local_admin.py --launch-link
```

Open the printed link on your computer within five minutes. Keep it private. The browser session expires after eight hours or when you lock it. Use another link to pair again. Keep the admin service off Caddy and keep PostgreSQL unexposed in production. The admin mounts receipts read-only and can render them only through a paired session.

## Test registration and payment administration

Run `./scripts/check-registration-admin.sh` to build the isolated public and admin services with synthetic entries. It checks session pairing, private receipt viewing, corrected transfer flags, repeat confirmation, reversal, cancellation, roster and card corrections, and audit records. In the browser, use **Registrations** to open a recent entry or paste a UUID, view its receipt, edit its roster or transfer details, and confirm payment after fixing flagged amounts or duplicate references. Reversal and cancellation require a reason. Original bills and receipts are preserved.

## Test registration reports and CSV

Open the [private admin service](#deploy-the-private-admin-service) and go to **Registrations**. Apply a module, date or status filter. The list, totals, charts and CSV share the same selection. The list shows 25 registrations per page. The regular CSV contains all matching entries, one per registration, and excludes CNIC and receipt references.

Date filters use Pakistan time and include the entire ending day. Unique-participant and institution counts deduplicate shared cards. The billed and discount totals exclude cancelled entries. Confirmed payments sum amounts from confirmed entries. The capacity section shows both matching entries and actual module occupancy. Open any row to use the existing registration review controls.

Run `./scripts/check-registration-admin.sh` against synthetic data to verify filtered reports and CSV, including overlapping rosters, cancelled rows and midnight boundaries. Run the local admin unit tests for request authorization and formula handling. Reporting reads existing admin views and requires no schema migration. Full-CNIC export remains deferred.

## V2 implementation records

- Track workstream dependencies in [todo.md](todo.md#v2-registration). Agree on shared interfaces before integrating dependent workstreams.
- Record product, design, technical, schema and operational decisions in [decisions.md](decisions.md) for user approval before adoption.
- Update [schema.md](schema.md) in the same commit as each approved database migration. Migrations define the database and the schema document explains what they implement.

## V2 data and consistency

- Version PostgreSQL migrations for participant cards, module settings, registrations and members, payments, discount codes and admin audit history. Store amounts as integer paisa and preserve the submitted price breakdown. Store timestamps in UTC and present deadlines in Pakistan time.
- Normalize ID numbers, encrypt stored CNICs and B-form numbers, and index a keyed digest for matching. Rate-limit public card lookup and allow it only for an open module. It returns full card fields other than the stored ID. Admin corrections update the shared card. Keep identifying records and receipts until organizers explicitly delete them. Keep personal and payment data out of routine logs.
- Validate module rules, roster identity, deadline, capacity, fee and discount on the server. Serialize submissions for the same module when checking capacity, and enforce uniqueness of active rosters regardless of order. Make submission retries idempotent. Revalidate roster edits and preserve the original bill.
- Validate receipt type and size on the server. Keep receipt review on the private admin path. Clean up uploaded receipts when submission fails. Record duplicate transaction references for explicit admin review.
- Persist admin payment confirmation and audit sensitive exports and registration changes, including the reason for cancellations and reversals.

## V3 workstream boundaries

- **V3-A Payment gateway** reuses the V2 bill and payment confirmation workflow. Verify provider callbacks server-side, match the payment to the billed entry and handle repeated callbacks safely. Keep manual transfer available independently.
- **V3-B Participant status** reads V2 entries and their existing status. Verify the participant’s access separately from the registration lookup. Return only that participant’s entry summaries, with no teammate contact details or receipts. Works with manual or gateway payments.
- **V3-C Admin roles** extends the local V2 admin app with staff permissions and module scope. Apply the same checks to lists, analytics, exports, receipts and edits. Existing admins retain full access during rollout.

- **V3-D Email notifications** adds delivery records when registrations are submitted or payments are confirmed. Deduplicate delivery jobs and support bounded automatic retries and audited manual resend. Use a local test inbox for development and verify production delivery through organization SMTP over TLS on port 465.

## Verification

Check generated page count and links, direct routes, responsive layout, keyboard focus, reduced motion and content accuracy. Keep the generated output out of Git.
