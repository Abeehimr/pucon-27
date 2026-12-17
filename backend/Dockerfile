FROM ghcr.io/astral-sh/uv:0.13.12 AS uv
FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 \
    PATH="/opt/venv/bin:${PATH}"
WORKDIR /app
COPY requirements.txt .
RUN --mount=from=uv,source=/uv,target=/usr/local/bin/uv \
    uv venv --no-python-downloads --python /usr/local/bin/python /opt/venv \
    && uv pip sync --no-cache --strict --only-binary :all: --python /opt/venv/bin/python requirements.txt \
    && mkdir -p /var/lib/pucon/receipts \
    && chown 10001:10001 /var/lib/pucon/receipts \
    && chmod 0700 /var/lib/pucon/receipts
COPY main.py migrate.py module_rules.py participant_cards.py pricing.py pricing_api.py receipts.py receipt_api.py registration_submission.py registration_api.py serve_production.py mail_worker.py ./
COPY migrations/ migrations/
USER 10001:10001
EXPOSE 8000
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000", "--no-proxy-headers"]
