# Roadmap

## Phase 0 — Repository foundation
- [x] FastAPI application scaffold
- [x] LanceDB storage adapter
- [x] Basic collection, insert and vector-search endpoints
- [x] Docker and pytest baseline

## Phase 1 — Retrieval core
- [ ] Stable collection and asset schemas with schema evolution
- [ ] Metadata filter DSL (avoid exposing raw filter expressions to untrusted clients)
- [ ] Full-text indexing and lexical retrieval
- [ ] Hybrid retrieval and configurable rank fusion
- [ ] Pagination, score normalization and explainable results
- [ ] Idempotent writes, update/delete and bulk ingestion

## Phase 2 — Multimodal pipeline
- [ ] Embedding provider SPI for text/image/audio/video
- [ ] Image-text cross-modal retrieval
- [ ] Audio transcription, speaker/segment metadata integration
- [ ] Video frame/clip and temporal segment retrieval
- [ ] Asynchronous ingestion jobs and status APIs

## Phase 3 — Enterprise service
- [ ] Tenant/workspace/project resource model
- [ ] Authentication and authorization integration (RBAC)
- [ ] Audit events and request tracing
- [ ] Rate limits, quotas and workload isolation
- [ ] API keys and service-to-service identity
- [ ] Collection lifecycle and index management

## Phase 4 — Production operations
- [ ] S3-compatible object storage adapter
- [ ] Backup/restore and disaster-recovery procedures
- [ ] Metrics, logs and distributed tracing
- [ ] Compaction and index rebuild workflows
- [ ] HA topology and failure recovery validation
- [ ] Load, soak, concurrency and fault-injection tests
