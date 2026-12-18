"""LanceDB storage helpers for versioned semantic embedding spaces."""
from __future__ import annotations

import hashlib
import re
from collections.abc import Iterable
from threading import Lock
from typing import Any

import lancedb
import pyarrow as pa


def semantic_table_name(dataset_id: str, model: str, dimension: int) -> str:
    profile = hashlib.sha1(f"{model}:{dimension}".encode()).hexdigest()[:10]
    safe_id = re.sub(r"[^a-zA-Z0-9_]", "_", dataset_id)
    return f"semantic_{safe_id}_{profile}"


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
    """Build a replacement table in bounded batches, then swap it into place."""
    db = lancedb.connect(uri)
    staging = name + "_staging"
    backup = name + "_backup"
    names = set(db.table_names())
    if staging in names:
        db.drop_table(staging, ignore_missing=True)
    if backup in names:
        db.drop_table(backup, ignore_missing=True)

    table = db.create_table(staging, schema=semantic_schema(dimension))
    indexed = 0
    for rows in batches:
        if rows:
            table.add(rows)
            indexed += len(rows)

    names = set(db.table_names())
    had_target = name in names
    if had_target:
        db.rename_table(name, backup)
    try:
        db.rename_table(staging, name)
    except Exception:
        if had_target:
            db.rename_table(backup, name)
        raise
    if had_target:
        db.drop_table(backup, ignore_missing=True)
    return indexed
