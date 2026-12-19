# PUCON architecture

The public website is static HTML and JavaScript. The browser calls a FastAPI service for registration. PostgreSQL holds registration records, and a Docker volume holds receipt images. A separate admin app lets organizers review both.

Open [network.html](network.html) from your local checkout in a browser for interactive diagrams. Hover an arrow, focus it with Tab, or tap its number to see how the connection works and why it exists. The same explanations are below each diagram.

A solid arrow shows who starts a connection. A dotted arrow shows a disk mount. Port numbers are defaults. The diagrams describe the checked-in configuration.

## Local development

`start-local.sh` serves the website from the laptop and runs the API, admin, and database in the `pucon-cards-test` Compose project. The containers share `pucon-cards-test_default`. A plain `docker compose up` uses the `pucon-dev` project and leaves the admin profile off unless enabled.

```mermaid
flowchart LR
  Visitor["Visitor browser"] -->|1 · HTTP 4173| Site["Static site · laptop"]
  Visitor -->|2 · HTTP 8000| API["FastAPI · api"]
  Organizer["Organizer browser"] -->|3 · HTTP 8765| Admin["Admin · admin"]
  API -->|4 · SQL 5432| DB["PostgreSQL · db"]
  Admin -->|5 · SQL 5432| DB
  API -.->|6 · read/write| Receipts[("Receipt volume")]
  Admin -.->|7 · read only| Receipts
  DB -.->|8 · read/write| PG[("PostgreSQL volume")]
```

| Edge | How | Why |
| --- | --- | --- |
| 1 | HTTP to `127.0.0.1:4173`, served by Python on the laptop | Lets you open the built website. |
| 2 | Browser directly calls `127.0.0.1:8000`. Docker forwards it to `api:8000`. | Loads module settings, checks prices, and submits registrations. |
| 3 | HTTP to `127.0.0.1:8765`. Docker forwards it to `admin:8765`. | Opens the private organizer app with a one-time link. |
| 4 | PostgreSQL on `db:5432` over the project bridge | Reads and writes local registration data. |
| 5 | PostgreSQL on the same bridge as `pucon_admin` | Lets the admin app browse and update the same records with its own permissions. |
| 6 | Receipts mounted at `/var/lib/pucon/receipts` | Lets the API save and clean up receipt images. |
| 7 | Same volume mounted read-only at `/receipts` | Lets organizers view receipt images without editing the files. |
| 8 | Database volume mounted at `/var/lib/postgresql/data` | Keeps PostgreSQL data when a container is replaced. |

The optional [standalone admin setup](../TRD.md#local-admin) runs the admin process on the laptop and connects to Docker PostgreSQL through `127.0.0.1:55432 → db:5432`. The standard local setup above keeps PostgreSQL inside Docker.

Sources [Base Compose file](../compose.yaml) · [Local startup](../scripts/start-local.sh) · [Standalone admin override](../compose.admin-tunnel.yaml)

## Production preview

An empty `PUCON_API_HOST` enables preview. Docker publishes the static frontend on port `18080`. The build shows registration as closed because it has no public API address.

```mermaid
flowchart LR
  Visitor["Visitor browser"] -->|1 · HTTP 18080| Site["Nginx · frontend"]
  Organizer["Organizer browser"] -->|2 · SSH forward| SSH["fydp SSH"]
  SSH -->|3 · loopback 8765| Admin["Admin · admin"]
  API["FastAPI · api"] -->|4 · SQL 5432| DB["PostgreSQL · db"]
  Admin -->|5 · SQL 5432| DB
  Mail["Optional mail · mail"] -->|6 · SQL 5432| DB
  Mail -->|7 · SMTP TLS 465| Gmail["Gmail SMTP"]
  API -.->|8 · read/write| Receipts[("Receipt volume")]
  Admin -.->|9 · read only| Receipts
  DB -.->|10 · read/write| PG[("PostgreSQL volume")]
```

| Edge | How | Why |
| --- | --- | --- |
| 1 | Plain HTTP on the server's `0.0.0.0:18080` forwards to `frontend:8080`. | Serves the static preview while the HTTPS route is being set up. |
| 2 | A local SSH forward carries the organizer's browser traffic to fydp. | Keeps admin access behind SSH. |
| 3 | The tunnel reaches server loopback `127.0.0.1:8765`, which Docker maps to `admin:8765`. | Opens the same one-time-link dashboard used in HTTPS mode. |
| 4 | `api → db:5432` over `pucon-production_default`, as `pucon_public` | Keeps the API available for internal release checks, with no published API port. |
| 5 | `admin → db:5432` over `pucon-production_admin-db`, as `pucon_admin` | Gives organizers a separate database connection with organizer permissions. |
| 6 | Optional `mail → db:5432` over `pucon-production_default`, as `pucon_mail` | Reads queued messages and records delivery state when the worker is running. |
| 7 | Outbound SMTP with TLS to `smtp.gmail.com:465` by default | Sends queued messages if mail is enabled and configured. |
| 8 | API read/write mount at `/var/lib/pucon/receipts` | Keeps the production receipt storage attached for the API. |
| 9 | Admin read-only mount at `/receipts` | Lets organizers review stored receipts. |
| 10 | Database read/write mount at `/var/lib/postgresql/data` | Preserves records across releases. |

The frontend, API, database, and optional mail worker join the default bridge. The admin bridge contains only admin and the database. The shared Caddy bridge is omitted in preview.

Sources [Production Compose file](../compose.prod.yaml) · [Preview override](../deploy/compose.preview.yaml) · [Frontend image build](../Dockerfile.frontend)

## Production HTTPS

Set `PUCON_API_HOST=pucon.pucit.edu.pk` once DNS and Caddy are ready. The browser uses one public HTTPS address for both pages and registration requests. The preview port is removed from the Compose configuration.

```mermaid
flowchart LR
  Visitor["Visitor browser"] -->|1 · HTTPS 443| Caddy["Caddy · server-gateway"]
  Caddy -->|2 · HTTP 8080| Site["Nginx · frontend"]
  Caddy -->|3 · HTTP 8000| API["FastAPI · api"]
  Organizer["Organizer browser"] -->|4 · SSH forward| SSH["fydp SSH"]
  SSH -->|5 · loopback 8765| Admin["Admin · admin"]
  API -->|6 · SQL 5432| DB["PostgreSQL · db"]
  Admin -->|7 · SQL 5432| DB
  Mail["Optional mail · mail"] -->|8 · SQL 5432| DB
  Mail -->|9 · SMTP TLS 465| Gmail["Gmail SMTP"]
  API -.->|10 · read/write| Receipts[("Receipt volume")]
  Admin -.->|11 · read only| Receipts
  DB -.->|12 · read/write| PG[("PostgreSQL volume")]
```

| Edge | How | Why |
| --- | --- | --- |
| 1 | HTTPS on `pucon.pucit.edu.pk:443` terminates at the `caddy` service in the standalone `server-gateway` project. | Gives visitors one encrypted entry point for pages and registrations. |
| 2 | Caddy sends page and asset requests over `pucon-proxy` to `pucon-frontend:8080`. | Nginx serves the static build. |
| 3 | Caddy sends `/api/*` over `pucon-proxy` to `pucon-api:8000`. | FastAPI handles registration, and Caddy applies request size limits. |
| 4 | An SSH local port forward carries admin HTTP traffic to fydp. | Gives the organizer a private, encrypted path to the server. |
| 5 | Server loopback `127.0.0.1:8765` forwards to `admin:8765`. | The one-time login link opens the admin app through the tunnel. |
| 6 | `api → db:5432` over `pucon-production_default`, as `pucon_public` | Lets the public API read and save registration data using limited database permissions. |
| 7 | `admin → db:5432` over `pucon-production_admin-db`, as `pucon_admin` | Lets organizers review and update records through a separate bridge and role. |
| 8 | Optional `mail → db:5432` over `pucon-production_default`, as `pucon_mail` | Lets the worker read pending messages and update delivery state. |
| 9 | Outbound SMTP with TLS to `smtp.gmail.com:465` by default | Delivers captain notifications independently of the registration request. |
| 10 | API read/write mount at `/var/lib/pucon/receipts` | Stores payment images outside the public web root and cleans up deleted receipts. |
| 11 | Admin read-only mount at `/receipts` | Lets organizers open the same images during payment review. |
| 12 | Database read/write mount at `/var/lib/postgresql/data` | Keeps records and the mail queue across container replacements. |

| Docker network | Members in the PUCON path | Purpose |
| --- | --- | --- |
| `pucon-proxy` | `server-gateway/caddy`, frontend, API | Connects the standalone gateway with PUCON. The API trusts forwarded client information from Caddy's configured address on this bridge. |
| `pucon-production_default` | API, PostgreSQL, optional mail worker | Carries API and mail database traffic. |
| `pucon-production_admin-db` | Admin, PostgreSQL | Gives admin a separate path to the same records. |

Caddy imports the PUCON site file and runs in a separate Compose project. PUCON's deploy verifies its network address and manages only PUCON services. PostgreSQL and the API have no host-published ports in production.

Sources [Production Compose file](../compose.prod.yaml) · [Caddy routes](../deploy/pucon.Caddyfile) · [Trusted proxy configuration](../backend/serve_production.py)

## Follow one registration

```mermaid
flowchart LR
  Visitor["Browser submits form and receipt"] --> API["API validates module, roster, fee and receipt"]
  API --> File["Receipt image in Docker volume"]
  API --> DB["Pending registration, payment record and receipt reference in PostgreSQL"]
  DB --> Queued["Database queues submission email"]
  File --> Review["Organizer opens receipt"]
  DB --> Review
  Review --> Confirm["Organizer confirms payment"]
  Confirm --> Confirmation["Database queues confirmation email"]
  Queued --> Worker["Optional mail worker sends to captain"]
  Confirmation --> Worker
```

The database stores the receipt reference, so recover the database and receipt volume as a pair. Admin confirmation updates the same registration seen by the API. Both automatic emails are queued in PostgreSQL even when the mail worker is off.

[Script flows and reference](scripts.md) · [Database schema](../schema.md) · [Setup commands](../readme.md)
