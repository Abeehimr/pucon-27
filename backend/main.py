import os

from fastapi import FastAPI
from starlette.middleware.trustedhost import TrustedHostMiddleware

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
hosts = os.getenv("PUCON_ALLOWED_HOSTS", "localhost,127.0.0.1")
allowed_hosts = [host.strip() for host in hosts.split(",") if host.strip()]
if not allowed_hosts or any("*" in host for host in allowed_hosts):
    raise ValueError("PUCON_ALLOWED_HOSTS must contain explicit hostnames")
app.add_middleware(TrustedHostMiddleware, allowed_hosts=allowed_hosts)


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}
