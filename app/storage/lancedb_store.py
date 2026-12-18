from pathlib import Path
from typing import Any

import lancedb
import pyarrow as pa


class LanceDBStore:
    """Small storage adapter; keep SDK-specific calls isolated in this module."""

    def __init__(self, uri: str):
        Path(uri).parent.mkdir(parents=True, exist_ok=True)
        self._db = lancedb.connect(uri)

    def close(self) -> None:
        # LanceDB local connections currently do not require explicit close.
        return None

    def list_collections(self) -> list[str]:
        return self._db.table_names()

    def create_collection(
        self, name: str, vector_dimension: int, vector_column: str = "vector"
    ) -> None:
        if name in self._db.table_names():
            raise ValueError(f"Collection already exists: {name}")
        schema = pa.schema(
            [
                pa.field("id", pa.string(), nullable=False),
                pa.field(vector_column, pa.list_(pa.float32(), vector_dimension)),
                pa.field("modality", pa.string()),
                pa.field("uri", pa.string()),
                pa.field("text", pa.string()),
                pa.field("metadata_json", pa.string()),
            ]
        )
        self._db.create_table(name, schema=schema)

    def add_records(self, name: str, records: list[dict[str, Any]]) -> int:
        import json

        table = self._db.open_table(name)
        rows = [
            {
                "id": item["id"],
                "vector": item["vector"],
                "modality": item.get("modality", "unknown"),
                "uri": item.get("uri"),
                "text": item.get("text"),
                "metadata_json": json.dumps(item.get("metadata", {}), ensure_ascii=False),
            }
            for item in records
        ]
        table.add(rows)
        return len(rows)

    def vector_search(
        self, name: str, vector: list[float], limit: int, where: str | None = None
    ) -> list[dict[str, Any]]:
        query = self._db.open_table(name).search(vector).limit(limit)
        if where:
            query = query.where(where)
        return query.to_list()
