# Web Console

## Purpose

The console is the operator/developer-facing management UI for the Multimodal Retrieval Engine. It complements, rather than replaces, the REST API and SDK.

## Navigation and initial scope

| Module | Initial UI scope | Backend integration |
|---|---|---|
| Overview | Service KPIs, request trend, storage and index status | Planned |
| Dataset management | Collection list, modality, record count and vector dimension | Collection list/create API exists; UI integration pending |
| Index management | Vector/full-text index inventory and lifecycle status | Planned |
| Retrieval playground | Text/image/video/audio query modes, strategy and Top-K controls, ranked result presentation | Planned; current results are static demo fixtures |
| Data ingestion | File/object storage/API entry points and task summary | Planned |
| Service & API | Endpoints, API keys and usage | Planned |
| Tenant & permissions | Tenant/workspace/project and RBAC administration | Planned |
| Operations | Health, latency, logs, task and index monitoring | Planned |

## Technology

- React + TypeScript + Vite
- Ant Design
- ECharts
- FastAPI REST API (same-origin `/api` proxy in development)

## Run locally

Start the backend from the repository root:

```bash
pip install -e ".[dev]"
uvicorn app.main:app --reload
```

Start the frontend in another terminal:

```bash
cd web
npm install
npm run dev
```

Open http://localhost:5173.

## Important implementation status

This commit establishes the frontend shell, navigation, responsive layout and page-level interaction prototypes. Most page content uses explicit demo fixtures and does not represent live service metrics, real indexed assets or actual retrieval results. The next implementation step is to define API contracts and connect each screen incrementally, beginning with collection listing/creation and then retrieval.

## UI integration sequence

1. Connect dataset list/create and show backend errors/loading/empty states.
2. Define collection schema and asset APIs; implement sample preview and pagination.
3. Implement index lifecycle APIs and progress reporting.
4. Implement retrieval request contract, embedding-provider selection and real ranked results.
5. Add ingestion jobs, object storage configuration and task status.
6. Add identity/RBAC, API key lifecycle, audit and operational telemetry.
