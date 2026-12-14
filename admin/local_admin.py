"""Launch the private PUCON admin app on this computer."""

import argparse
import asyncio
from getpass import getpass
import hmac
import json
from pathlib import Path
import secrets
import socket
import sys
import webbrowser

import asyncpg
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import HTMLResponse, JSONResponse, Response
import uvicorn

from settings import settings_router

ASSETS = Path(__file__).parent
DATABASE_USER = "pucon_admin"
COOKIE = "pucon_admin_session"
RESPONSE_HEADERS = {
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self'; "
                               "connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
}


def create_app(pool, port: int, launch_token: str) -> FastAPI:
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    host = f"127.0.0.1:{port}"
    origin = f"http://{host}"
    unused_token = launch_token
    session: str | None = None
    html = (ASSETS / "index.html").read_text(encoding="utf8")
    script = (ASSETS / "admin.js").read_text(encoding="utf8")
    stylesheet = (ASSETS / "admin.css").read_text(encoding="utf8")
    settings_script = (ASSETS / "settings.js").read_text(encoding="utf8")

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
        if not session or not hmac.compare_digest(provided.encode(), session.encode()):
            raise HTTPException(401, "Open the private launch link to connect.")

    @app.get("/", response_class=HTMLResponse)
    async def page():
        return HTMLResponse(html)

    @app.get("/admin.js")
    async def javascript():
        return Response(script, media_type="text/javascript")

    @app.get("/settings.js")
    async def settings_javascript():
        return Response(settings_script, media_type="text/javascript")

    @app.get("/admin.css")
    async def css():
        return Response(stylesheet, media_type="text/css")

    @app.post("/api/session")
    async def open_session(request: Request):
        nonlocal unused_token, session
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
        if not isinstance(token, str) or not unused_token or not hmac.compare_digest(
            token.encode("utf-8", errors="replace"), unused_token.encode()
        ):
            raise HTTPException(401, "Launch link is invalid or used. Restart the local app.")
        unused_token = ""
        try:
            await pool.execute("SELECT pucon_api.record_admin_session()")
        except (asyncpg.PostgresError, OSError, TimeoutError):
            raise HTTPException(503, "Could not record the admin session. Check the database and restart.") from None
        session = secrets.token_urlsafe(32)
        response = Response(status_code=204)
        response.set_cookie(COOKIE, session, httponly=True, samesite="strict", path="/api")
        return response

    @app.get("/api/dashboard")
    async def dashboard(request: Request):
        await require_session(request)
        try:
            database = await pool.fetchrow("SELECT session_user AS actor, current_database() AS database")
            events = await pool.fetch("""
                SELECT actor, action, resource_key, occurred_at FROM public.admin_audit
                WHERE actor = session_user ORDER BY id DESC LIMIT 20
            """)
        except (asyncpg.PostgresError, OSError, TimeoutError):
            raise HTTPException(503, "The database connection is unavailable.") from None
        return {"actor": database["actor"], "database": database["database"],
                "events": [dict(row) for row in events]}

    @app.post("/api/logout")
    async def logout(request: Request):
        nonlocal session
        await require_session(request)
        session = None
        response = Response(status_code=204)
        response.delete_cookie(COOKIE, path="/api", httponly=True, samesite="strict")
        return response

    app.include_router(settings_router(pool, require_session))
    return app


def system_keyring():
    # Use OS-backed stores explicitly. Never fall back to a plaintext keyring.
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
                    create_app(pool, port, token), access_log=False, proxy_headers=False,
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


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--db-port", type=int, default=55432, help="Port of the local DB or SSH tunnel")
    parser.add_argument("--database", default="pucon")
    parser.add_argument("--replace-password", action="store_true")
    parser.add_argument("--no-browser", action="store_true")
    raise SystemExit(asyncio.run(serve(parser.parse_args())))
