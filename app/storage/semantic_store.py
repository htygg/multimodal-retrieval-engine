"""LanceDB storage helpers for versioned semantic embedding spaces."""
from __future__ import annotations

import hashlib
import re
from collections.abc import Iterable
from threading import Lock
from uuid import uuid4
from typing import Any

import lancedb
import pyarrow as pa


def semantic_table_name(dataset_id: str, model: str, dimension: int) -> str:
    profile = hashlib.sha1(f"{model}:{dimension}".encode()).hexdigest()[:10]
    safe_id = re.sub(r"[^a-zA-Z0-9_]", "_", dataset_id)
    return f"semantic_{safe_id}_{profile}_{uuid4().hex[:8]}"


def semantic_schema(dimension: int) -> pa.Schema:
    return pa.schema(
        [
            pa.field("id", pa.string(), nullable=False),
            pa.field("vector", pa.list_(pa.float32(), dimension), nullable=False),
            pa.field("filename", pa.string()),
            pa.field("scene", pa.string()),
            pa.field("tags", pa.list_(pa.string())),
            pa.field("caption", pa.string()),
            pa.field("width", pa.int32()),
            pa.field("height", pa.int32()),
        ]
    )


_rebuild_lock = Lock()


def rebuild_semantic_table(
    uri: str,
    name: str,
    dimension: int,
    batches: Iterable[list[dict[str, Any]]],
) -> int:
    """Serialize in-process rebuilds; multi-process coordination is not provided."""
    with _rebuild_lock:
        return _rebuild_semantic_table(uri, name, dimension, batches)


def _rebuild_semantic_table(
    uri: str,
    name: str,
    dimension: int,
    batches: Iterable[list[dict[str, Any]]],
) -> int:
    """Build a new immutable-profile table; Catalog switches the active pointer."""
    db = lancedb.connect(uri)
    table = db.create_table(name, schema=semantic_schema(dimension))
    indexed = 0
    try:
        for rows in batches:
            if rows:
                table.add(rows)
                indexed += len(rows)
    except Exception:
        db.drop_table(name, ignore_missing=True)
        raise
    return indexed
