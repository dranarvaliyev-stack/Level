# Build from the project folder, because the API reads shared/ and the loader reads web/public/data:
#   docker build -f backend/Dockerfile -t safesteps-api .
FROM python:3.13-slim
COPY --from=ghcr.io/astral-sh/uv:latest /uv /bin/uv
WORKDIR /srv/backend
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy PATH="/srv/backend/.venv/bin:$PATH"
COPY backend/pyproject.toml backend/uv.lock ./
RUN uv sync --frozen --no-dev
COPY shared /srv/shared
COPY backend/ ./
COPY web/public/data/network.bin.gz web/public/data/*.json web/public/data/*.geojson /srv/web/public/data/
RUN useradd --system --home /srv api && mkdir -p /srv/backend/photos && chown api /srv/backend/photos
USER api
EXPOSE 8000
HEALTHCHECK --interval=30s --start-period=20s CMD python -c "import urllib.request as u; u.urlopen('http://localhost:8000/health', timeout=4)"
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
