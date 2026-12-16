"""Launch the private PUCON admin app on this computer."""

import argparse
import asyncio
from getpass import getpass
import hmac
import json
import os
from pathlib import Path
import secrets
import socket
import sys
from time import monotonic
import webbrowser

import asyncpg
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import HTMLResponse, JSONResponse, Response
import uvicorn

from settings import settings_router
from registrations import participants_router, registrations_router
from reporting import reporting_router

ASSETS = Path(__file__).parent
DATABASE_USER = "pucon_admin"
COOKIE = "pucon_admin_session"
LAUNCH_SOCKET = Path("/tmp/pucon-admin/launch.sock")
LAUNCH_TTL = 300
SESSION_TTL = 8 * 60 * 60
RESPONSE_HEADERS = {
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self'; "
                               "connect-src 'self'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
}


class AdminSessions:
    def __init__(self, launch_token=""):
        self.launch_token = launch_token
        self.launch_until = monotonic() + LAUNCH_TTL
        self.cookie = ""
        self.session_until = 0.0

    def issue(self):
        self.launch_token = secrets.token_urlsafe(32)
        self.launch_until = monotonic() + LAUNCH_TTL
        return self.launch_token

    def redeem(self, token):
        if not isinstance(token, str) or not self.launch_token or monotonic() >= self.launch_until:
            return False
        if not hmac.compare_digest(token.encode(errors="replace"), self.launch_token.encode()):
            return False
        self.launch_token = ""
        return True

    def open(self):
        self.cookie = secrets.token_urlsafe(32)
        self.session_until = monotonic() + SESSION_TTL
        return self.cookie

    def valid(self, provided):
        return bool(self.cookie and monotonic() < self.session_until
                    and hmac.compare_digest(provided.encode(), self.cookie.encode()))


def create_app(pool, port: int, launch_token: str = "", *, sessions=None, receipt_directory=None) -> FastAPI:
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    host = f"127.0.0.1:{port}"
    origin = f"http://{host}"
    sessions = sessions or AdminSessions(launch_token)
    html = (ASSETS / "index.html").read_text(encoding="utf8")
    script = (ASSETS / "admin.js").read_text(encoding="utf8")
    stylesheet = (ASSETS / "admin.css").read_text(encoding="utf8")
    settings_script = (ASSETS / "settings.js").read_text(encoding="utf8")
    registrations_script = (ASSETS / "registrations.js").read_text(encoding="utf8")
    reporting_script = (ASSETS / "reporting.js").read_text(encoding="utf8")

    @app.middleware("http")
    async def local_only(request: Request, call_next):
        if request.headers.get("host") != host:
            return JSONResponse({"detail": "Invalid local host."}, status_code=400, headers=RESPONSE_HEADERS)
        if request.method not in {"GET", "HEAD"} and request.headers.get("origin") != origin:
            return JSONResponse({"detail": "Local origin required."}, status_code=403, headers=RESPONSE_HEADERS)
        response = await call_next(request)
        response.headers.update(RESPONSE_HEADERS)
        return response

    async def require_session(request: Request):
        provided = request.cookies.get(COOKIE, "")
        if not sessions.valid(provided):
            raise HTTPException(401, "Open the private launch link to connect.")

    @app.get("/audit", response_class=HTMLResponse)
    @app.get("/discounts", response_class=HTMLResponse)
    @app.get("/participants/{card_id:uuid}", response_class=HTMLResponse)
    @app.get("/participants", response_class=HTMLResponse)
    @app.get("/modules", response_class=HTMLResponse)
    @app.get("/registrations/{entry_id:uuid}", response_class=HTMLResponse)
    @app.get("/registrations", response_class=HTMLResponse)
    @app.get("/", response_class=HTMLResponse)
    async def page():
        return HTMLResponse(html)

    @app.get("/admin.js")
    async def javascript():
        return Response(script, media_type="text/javascript")

    @app.get("/settings.js")
    async def settings_javascript():
        return Response(settings_script, media_type="text/javascript")

    @app.get("/registrations.js")
    async def registrations_javascript():
        return Response(registrations_script, media_type="text/javascript")

    @app.get("/reporting.js")
    async def reporting_javascript():
        return Response(reporting_script, media_type="text/javascript")

    @app.get("/admin.css")
    async def css():
        return Response(stylesheet, media_type="text/css")

    @app.post("/api/session")
    async def open_session(request: Request):
        if request.headers.get("content-type", "").split(";", 1)[0].lower() != "application/json":
            raise HTTPException(415, "JSON required.")
        body = bytearray()
        async for chunk in request.stream():
            if len(body) + len(chunk) > 512:
                raise HTTPException(413, "Invalid launch request.")
            body.extend(chunk)
        try:
            document = json.loads(body)
            token = document.get("token") if isinstance(document, dict) else None
        except (UnicodeError, ValueError):
            token = None
        if not sessions.redeem(token):
            raise HTTPException(401, "Launch link is invalid, expired or used. Request a new link.")
        try:
            await pool.execute("SELECT pucon_api.record_admin_session()")
        except (asyncpg.PostgresError, OSError, TimeoutError):
            raise HTTPException(503, "Could not record the admin session. Check the database and request a new link.") from None
        session = sessions.open()
        response = Response(status_code=204)
        response.set_cookie(COOKIE, session, httponly=True, samesite="strict", path="/api")
        return response

    @app.get("/api/dashboard")
    async def dashboard(request: Request):
        await require_session(request)
        try:
            database = await pool.fetchrow("SELECT session_user AS actor, current_database() AS database")
            events = await pool.fetch("""
                SELECT event.actor, event.action, event.occurred_at,
                       CASE WHEN event.action = 'participant_corrected' THEN card.participant_uuid::text
                            ELSE event.resource_key END AS resource_key
                FROM (SELECT actor, action, resource_key, occurred_at, id FROM public.admin_audit
                      WHERE actor = session_user ORDER BY id DESC LIMIT 20) event
                LEFT JOIN public.admin_cards card ON event.action = 'participant_corrected'
                    AND card.id::text = event.resource_key
                ORDER BY event.id DESC
            """)
        except (asyncpg.PostgresError, OSError, TimeoutError):
            raise HTTPException(503, "The database connection is unavailable.") from None
        return {"actor": database["actor"], "database": database["database"],
                "events": [dict(row) for row in events]}

    @app.post("/api/logout")
    async def logout(request: Request):
        await require_session(request)
        sessions.cookie = ""
        response = Response(status_code=204)
        response.delete_cookie(COOKIE, path="/api", httponly=True, samesite="strict")
        return response

    app.include_router(settings_router(pool, require_session))
    app.include_router(participants_router(pool, require_session))
    app.include_router(registrations_router(pool, require_session, receipt_directory))
    app.include_router(reporting_router(pool, require_session))
    return app


def system_keyring():
    # Development uses an OS-backed credential store.
    if sys.platform.startswith("linux"):
        from keyring.backends.SecretService import Keyring
    elif sys.platform == "darwin":
        from keyring.backends.macOS import Keyring
    elif sys.platform == "win32":
        from keyring.backends.Windows import WinVaultKeyring as Keyring
    else:
        raise RuntimeError("This platform has no configured system credential store.")
    return Keyring()


def connection_hint(error: Exception) -> str:
    sqlstate = getattr(error, "sqlstate", None)
    if sqlstate == "28P01":
        return "PostgreSQL rejected the password. Check it or run with --replace-password."
    if sqlstate == "28000":
        message = str(error).lower()
        if "not permitted to log in" in message:
            return "The pucon_admin role cannot log in. Run ALTER ROLE pucon_admin LOGIN as the migration owner."
        if "pg_hba.conf" in message:
            return "PostgreSQL rejected the connection rule. Check that the local port or SSH tunnel reaches the intended database."
        return "PostgreSQL rejected authorization. Check that the connection reaches the intended database and pucon_admin can log in."
    if sqlstate == "3D000":
        return "The database name was not found. Check --database and the port or tunnel."
    if sqlstate in {"42P01", "42501"}:
        return "Run the migrations on the target database and check the pucon_admin grants."
    return "Check the database port or tunnel and the local keychain."


async def serve(args):
    try:
        keyring = system_keyring()
        account = f"{DATABASE_USER}@127.0.0.1:{args.db_port}/{args.database}"
        password = None if args.replace_password else keyring.get_password("pucon-local-admin", account)
        new_password = password is None
        if new_password:
            if not sys.stdin.isatty():
                raise RuntimeError("Run in a terminal to set the database password in your system keychain.")
            password = getpass("Admin PostgreSQL password: ")
            if not password:
                raise RuntimeError("A database password is required.")
    except Exception:
        print("Could not get an admin password from the system keychain. "
              "Unlock the keychain and run from an interactive terminal.", file=sys.stderr)
        return 1

    try:
        async with asyncpg.create_pool(host="127.0.0.1", port=args.db_port, database=args.database,
                                       user=DATABASE_USER, password=password, min_size=1, max_size=2,
                                       timeout=5, command_timeout=5) as pool:
            if await pool.fetchval("SELECT session_user") != DATABASE_USER:
                raise RuntimeError("Unexpected database role.")
            await pool.fetchval("SELECT 1 FROM public.admin_audit LIMIT 1")
            if new_password:
                try:
                    keyring.set_password("pucon-local-admin", account, password)
                except Exception:
                    print("The system keychain rejected the password. Admin did not start.", file=sys.stderr)
                    return 1
            del password
            with socket.socket() as listener:
                listener.bind(("127.0.0.1", 0))
                listener.listen()
                port = listener.getsockname()[1]
                token = secrets.token_urlsafe(32)
                server = uvicorn.Server(uvicorn.Config(
                    create_app(pool, port, token, receipt_directory=Path(args.receipt_dir) if args.receipt_dir else None), access_log=False, proxy_headers=False,
                ))
                launch_url = f"http://127.0.0.1:{port}/#token={token}"
                print(f"Private launch link (one use): {launch_url}", flush=True)
                server_task = asyncio.create_task(server.serve(sockets=[listener]))
                while not server.started and not server_task.done():
                    await asyncio.sleep(0.05)
                if server.started and not args.no_browser:
                    await asyncio.to_thread(webbrowser.open, launch_url)
                await server_task
    except (asyncpg.PostgresError, OSError, TimeoutError, RuntimeError) as exc:
        print(f"Admin did not start ({type(exc).__name__}). {connection_hint(exc)}", file=sys.stderr)
        return 1
    return 0



async def serve_container():
    port = int(os.environ.get("PUCON_ADMIN_PORT", "8765"))
    secret_path = Path(os.environ["PUCON_ADMIN_DB_PASSWORD_FILE"])
    password = secret_path.read_text(encoding="utf-8").rstrip("\r\n")
    if not password:
        raise RuntimeError("Admin database secret is empty.")
    sessions = AdminSessions()
    async with asyncpg.create_pool(
        host="db", database=os.environ.get("PGDATABASE", "pucon"), user=DATABASE_USER,
        password=password, min_size=1, max_size=2, timeout=5, command_timeout=5,
    ) as pool:
        if await pool.fetchval("SELECT session_user") != DATABASE_USER:
            raise RuntimeError("Unexpected database role.")
        await pool.fetchval("SELECT 1 FROM public.admin_registration_details LIMIT 1")
        LAUNCH_SOCKET.parent.mkdir(mode=0o700, exist_ok=True)
        LAUNCH_SOCKET.unlink(missing_ok=True)

        async def send_link(_reader, writer):
            try:
                writer.write(f"http://127.0.0.1:{port}/#token={sessions.issue()}\n".encode())
                await writer.drain()
            finally:
                writer.close()
                await writer.wait_closed()

        socket_server = await asyncio.start_unix_server(send_link, path=LAUNCH_SOCKET)
        LAUNCH_SOCKET.chmod(0o600)
        try:
            async with socket_server:
                app = create_app(pool, port, sessions=sessions, receipt_directory=Path("/receipts"))
                await uvicorn.Server(uvicorn.Config(app, host="0.0.0.0", port=8765, access_log=False,
                                                    proxy_headers=False)).serve()
        finally:
            LAUNCH_SOCKET.unlink(missing_ok=True)
    return 0


async def print_launch_link():
    reader, writer = await asyncio.open_unix_connection(LAUNCH_SOCKET)
    try:
        print((await asyncio.wait_for(reader.readline(), 3)).decode().strip())
    finally:
        writer.close()
        await writer.wait_closed()
    return 0


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--server", action="store_true", help="Run the private Docker service")
    mode.add_argument("--launch-link", action="store_true", help="Issue a one-use link from inside the admin container")
    parser.add_argument("--db-port", type=int, default=55432, help="Port of the local development database")
    parser.add_argument("--database", default="pucon")
    parser.add_argument("--receipt-dir", help="Optional local receipt directory for development")
    parser.add_argument("--replace-password", action="store_true")
    parser.add_argument("--no-browser", action="store_true")
    arguments = parser.parse_args()
    try:
        task = serve_container() if arguments.server else print_launch_link() if arguments.launch_link else serve(arguments)
        raise SystemExit(asyncio.run(task))
    except (asyncpg.PostgresError, OSError, TimeoutError, RuntimeError, KeyError, ValueError) as exc:
        print(f"Admin service unavailable ({type(exc).__name__}). Check database, migration and secret configuration.",
              file=sys.stderr)
        raise SystemExit(1) from None
