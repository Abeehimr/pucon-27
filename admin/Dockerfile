FROM ghcr.io/astral-sh/uv:0.13.12 AS uv
FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PATH="/opt/venv/bin:${PATH}"
WORKDIR /app
COPY requirements.txt .
RUN --mount=from=uv,source=/uv,target=/usr/local/bin/uv \
    uv venv --no-python-downloads /opt/venv \
    && uv pip install --no-cache --python /opt/venv/bin/python -r requirements.txt
COPY local_admin.py settings.py registrations.py reporting.py index.html admin.js settings.js registrations.js reporting.js admin.css ./
USER 10001:10001
EXPOSE 8765
CMD ["python", "local_admin.py", "--server"]
