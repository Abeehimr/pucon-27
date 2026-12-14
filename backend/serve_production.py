"""Run FastAPI behind one explicitly trusted Caddy peer in production."""

from ipaddress import ip_address
import os



def trusted_proxy_address(value: str) -> str:
    address = ip_address(value)
    if address.is_unspecified or address.is_loopback or address.is_multicast or "%" in value:
        raise ValueError("PUCON_TRUSTED_PROXY_IP must be Caddy's specific Docker network address")
    return str(address)


if __name__ == "__main__":
    import uvicorn

    try:
        proxy = trusted_proxy_address(os.environ.get("PUCON_TRUSTED_PROXY_IP", ""))
    except ValueError as error:
        raise SystemExit("Set PUCON_TRUSTED_PROXY_IP to Caddy's specific Docker network address") from error
    uvicorn.run("main:app", host="0.0.0.0", port=8000, proxy_headers=True, forwarded_allow_ips=proxy)
