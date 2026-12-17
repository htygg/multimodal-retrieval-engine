# Multimodal Retrieval Engine

An enterprise-oriented multimodal retrieval service built with **LanceDB SDK + FastAPI**.

> Initial scaffold: a modular service foundation, not a claim of feature parity with LanceDB Enterprise. Enterprise capabilities such as HA, distributed coordination, multi-tenancy isolation, backup/restore, observability and operational governance will be implemented and validated incrementally.

## Goals

- Store and retrieve multimodal assets and their metadata.
- Support vector, metadata and hybrid retrieval behind stable APIs.
- Keep embedding generation pluggable: text/image/audio/video embedding models are external providers.
- Provide a service layer for authentication, tenant boundaries, index lifecycle and operational controls.
- Keep LanceDB-specific code behind a storage adapter.

## Architecture (initial)

```text
Client / SDK
    |
    v
FastAPI (API, validation, auth boundary)
    |
    +---- Asset / Collection / Search services
    |          |
    |          +---- Embedding provider interface (planned)
    |          +---- Query planner (planned)
    |
    v
LanceDB adapter
    |
    v
LanceDB tables + vector indexes

Object storage (S3/OBS/MinIO) holds large binary payloads;
LanceDB stores references, metadata and vector columns.
```

## Quick start

Python 3.11+ is recommended.

```bash
python -m venv .venv
source .venv/bin/activate
pip install -e ".[dev]"
cp .env.example .env
uvicorn app.main:app --reload
```

- Health: http://localhost:8000/api/v1/health
- API docs: http://localhost:8000/docs

By default, LanceDB data is stored under `./data/lancedb`.

## Initial API

- `GET /health` — liveness check.
- `GET /api/v1/collections` — list collections.
- `POST /api/v1/collections/{name}` — create a collection with an explicit vector dimension.
- `POST /api/v1/collections/{name}/records` — insert records.
- `POST /api/v1/search` — vector search against a collection.

The first iteration accepts precomputed vectors. Model inference and modality-specific preprocessing are deliberately decoupled from the retrieval engine.


## Web Console (preview)

The React + TypeScript console lives in `web/`. It currently provides a navigable UI prototype for:
- Overview dashboard
- Dataset and index management
- Multimodal retrieval playground
- Data ingestion
- API/service management, tenant & permission management, and operations monitoring

The console currently uses clearly marked demo data for most pages; it is **not yet wired to the backend APIs** except for the configured development proxy. Do not interpret dashboard metrics or playground results as live engine output.

Start the frontend in a separate terminal:

```bash
cd web
npm install
npm run dev
```

Open http://localhost:5173. The Vite development server proxies `/api` requests to the FastAPI service at http://localhost:8000.

See [docs/UI_CONSOLE.md](docs/UI_CONSOLE.md) for the console scope and integration plan.

## Development

```bash
pytest
ruff check .
ruff format --check .
```

## Roadmap

1. **Foundation** — API contracts, LanceDB adapter, collection and record lifecycle.
2. **Retrieval** — vector search, metadata filtering, full-text search and hybrid ranking.
3. **Multimodal** — pluggable embedding providers, image/text cross-modal search, audio/video segment indexing.
4. **Enterprise controls** — tenant/project isolation, RBAC integration, audit, quotas, rate limiting and API keys.
5. **Production readiness** — object storage integration, backup/restore, HA design, metrics/tracing, load and recovery tests.

See [docs/ROADMAP.md](docs/ROADMAP.md) and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
