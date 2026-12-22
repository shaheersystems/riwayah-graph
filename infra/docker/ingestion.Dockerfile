# syntax=docker/dockerfile:1

FROM python:3.12-slim AS runner
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app/ingestion

RUN groupadd --system riwayah && useradd --system --gid riwayah --create-home riwayah

COPY ingestion/pyproject.toml ./pyproject.toml
COPY ingestion/src ./src
RUN pip install --no-cache-dir .

USER riwayah
WORKDIR /app

ENTRYPOINT ["riwayah-ingest"]
CMD ["--help"]
