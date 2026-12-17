from typing import Any

from pydantic import BaseModel, Field


class HealthResponse(BaseModel):
    status: str = "ok"


class CollectionCreateRequest(BaseModel):
    vector_dimension: int = Field(gt=0, le=65536)
    vector_column: str = "vector"


class CollectionResponse(BaseModel):
    name: str
    vector_dimension: int


class RecordInput(BaseModel):
    id: str
    vector: list[float]
    modality: str = "unknown"
    uri: str | None = None
    text: str | None = None
    metadata: dict[str, Any] = Field(default_factory=dict)


class RecordUpsertRequest(BaseModel):
    records: list[RecordInput] = Field(min_length=1)


class SearchRequest(BaseModel):
    collection: str
    vector: list[float]
    limit: int = Field(default=10, ge=1, le=1000)
    filter: str | None = None


class SearchHit(BaseModel):
    id: str
    score: float | None = None
    record: dict[str, Any]


class SearchResponse(BaseModel):
    hits: list[SearchHit]
