# Architecture

## Design principles

1. **LanceDB is the retrieval/storage engine, not the entire enterprise platform.** The service owns API contracts, tenancy, policy enforcement and operational workflows.
2. **Separate binary object storage from vector/index storage.** Large media objects should normally live in S3-compatible storage (for example OBS/MinIO); LanceDB stores object references, metadata and embeddings.
3. **Decouple embedding inference.** The engine accepts vectors and exposes provider interfaces in a later iteration; it should not hardwire one VLM or embedding model.
4. **Keep SDK-specific behavior behind an adapter.** This limits the impact of SDK/API evolution and supports future storage backends.

## Logical components

- API layer: request validation, versioning and error mapping.
- Service layer (next iteration): collection, asset, indexing and retrieval orchestration.
- Retrieval layer (next iteration): query planning, vector search, lexical search, metadata filtering and rank fusion.
- Storage adapter: LanceDB connection, table lifecycle, writes and search.
- Object storage adapter (planned): media upload/download and lifecycle policies.
- Platform integration (planned): identity, authorization, audit, metrics and tracing.

## Initial data shape

A record contains a stable ID, modality, optional object URI, optional text, metadata and an embedding vector. Video/audio should be represented as assets plus time-bounded segments rather than embedding an entire long media file as one indivisible record.

## Deployment evolution

- Local development: embedded LanceDB in a single API process.
- Shared service: API replicas with a deliberately designed shared storage topology; validate concurrent read/write semantics and filesystem/object-store behavior before scaling horizontally.
- Production: define durability, backup/restore, compaction, index rebuild, concurrency and recovery SLOs through architecture and load tests. Do not assume that adding FastAPI replicas alone provides high availability.
