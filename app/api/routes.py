from fastapi import APIRouter, HTTPException, Request

from app.models.schemas import (
    CollectionCreateRequest,
    CollectionResponse,
    HealthResponse,
    RecordUpsertRequest,
    SearchHit,
    SearchRequest,
    SearchResponse,
)

router = APIRouter()


def get_store(request: Request):
    return request.app.state.store


@router.get("/health", response_model=HealthResponse)
def health():
    return HealthResponse()


@router.get("/collections", response_model=list[str])
def list_collections(request: Request):
    return get_store(request).list_collections()


@router.post("/collections/{name}", response_model=CollectionResponse, status_code=201)
def create_collection(name: str, body: CollectionCreateRequest, request: Request):
    try:
        get_store(request).create_collection(name, body.vector_dimension, body.vector_column)
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return CollectionResponse(name=name, vector_dimension=body.vector_dimension)


@router.post("/collections/{name}/records", status_code=201)
def add_records(name: str, body: RecordUpsertRequest, request: Request):
    try:
        count = get_store(request).add_records(name, [item.model_dump() for item in body.records])
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {"inserted": count}


@router.post("/search", response_model=SearchResponse)
def search(body: SearchRequest, request: Request):
    try:
        rows = get_store(request).vector_search(
            body.collection, body.vector, body.limit, body.filter
        )
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    hits = [
        SearchHit(id=str(row.get("id", "")), score=row.get("_distance"), record=row)
        for row in rows
    ]
    return SearchResponse(hits=hits)
