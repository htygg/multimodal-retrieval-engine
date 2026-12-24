import base64
import hashlib
import json
import math
import sqlite3
from collections import Counter
from contextlib import closing
from io import BytesIO
from pathlib import Path
from threading import Lock
from uuid import uuid4

import lancedb
import pyarrow as pa
from fastapi import APIRouter, Depends, Form, HTTPException, Query, Response, UploadFile
from lancedb.index import FTS
from PIL import Image, ImageOps
from pydantic import BaseModel, ConfigDict, Field

from app.core.config import get_settings
from app.services.embeddings import EmbeddingProviderError, get_embedding_provider
from app.services.hybrid_search import reciprocal_rank_fusion
from app.services.index_jobs import (
    create_job,
    ensure_job_schema,
    get_job,
    list_jobs,
    request_cancel,
    retry_job,
)
from app.services.rerankers import RerankerProviderError, get_reranker_provider

router = APIRouter(prefix="/datasets", tags=["Image datasets"])
write_lock = Lock()
LEGACY_PREFIX = "images_"
TABLE_PREFIX = "images_v3_"
FEATURE_VERSION = "color-spatial-v2"

schema = pa.schema(
    [
        ("id", pa.string()),
        ("filename", pa.string()),
        ("scene", pa.string()),
        ("tags", pa.list_(pa.string())),
        ("caption", pa.string()),
        ("width", pa.int32()),
        ("height", pa.int32()),
        ("thumbnail", pa.binary()),
        ("original", pa.binary()),
        ("vector", pa.list_(pa.float32(), 192)),
    ]
)
columns = schema.names[:7]


class Dataset(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    project: str = Field(min_length=1, max_length=80)
    name: str = Field(min_length=1, max_length=100)
    description: str = Field(default="", max_length=500)
    owner: str = Field(default="", max_length=100)


class DatasetUpdate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    name: str | None = Field(default=None, min_length=1, max_length=100)
    description: str | None = Field(default=None, max_length=500)
    owner: str | None = Field(default=None, max_length=100)


class ImageUpdate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    scene: str | None = Field(default=None, min_length=1, max_length=80)
    tags: list[str] | None = Field(default=None, max_length=30)
    caption: str | None = Field(default=None, max_length=500)


class BatchImageUpdate(ImageUpdate):
    image_ids: list[str] = Field(min_length=1, max_length=500)


class BatchImageDelete(BaseModel):
    image_ids: list[str] = Field(min_length=1, max_length=500)


def _ensure_column(db, table_name: str, column_name: str, definition: str):
    existing = {row["name"] for row in db.execute(f"PRAGMA table_info({table_name})")}
    if column_name not in existing:
        db.execute(f"ALTER TABLE {table_name} ADD COLUMN {column_name} {definition}")


def catalog():
    root = Path(get_settings().asset_root)
    root.mkdir(parents=True, exist_ok=True)
    with closing(sqlite3.connect(root / "catalog.sqlite", check_same_thread=False)) as db:
        db.row_factory = sqlite3.Row
        db.execute(
            """CREATE TABLE IF NOT EXISTS datasets(
            id TEXT PRIMARY KEY, project TEXT, name TEXT, description TEXT,
            created TEXT DEFAULT CURRENT_TIMESTAMP, UNIQUE(project,name))"""
        )
        _ensure_column(db, "datasets", "owner", "TEXT NOT NULL DEFAULT ''")
        _ensure_column(db, "datasets", "status", "TEXT NOT NULL DEFAULT 'active'")
        _ensure_column(db, "datasets", "updated", "TEXT")
        db.execute(
            """CREATE TABLE IF NOT EXISTS dataset_tags(
            dataset_id TEXT NOT NULL, name TEXT NOT NULL, category TEXT NOT NULL DEFAULT '',
            color TEXT NOT NULL DEFAULT 'blue', source TEXT NOT NULL DEFAULT 'manual',
            created TEXT DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(dataset_id,name))"""
        )
        db.execute(
            """CREATE TABLE IF NOT EXISTS dataset_stats(
            dataset_id TEXT PRIMARY KEY, record_count INTEGER NOT NULL,
            storage_bytes INTEGER NOT NULL, scene_counts_json TEXT NOT NULL DEFAULT '{}',
            updated_at TEXT DEFAULT CURRENT_TIMESTAMP)"""
        )
        db.execute(
            """CREATE TABLE IF NOT EXISTS semantic_indexes(
            dataset_id TEXT PRIMARY KEY, model TEXT NOT NULL, dimension INTEGER NOT NULL,
            table_name TEXT NOT NULL, indexed_count INTEGER NOT NULL DEFAULT 0,
            is_stale INTEGER NOT NULL DEFAULT 0,
            updated_at TEXT DEFAULT CURRENT_TIMESTAMP)"""
        )
        _ensure_column(db, "semantic_indexes", "is_stale", "INTEGER NOT NULL DEFAULT 0")
        db.execute(
            """CREATE TABLE IF NOT EXISTS fts_indexes(
            dataset_id TEXT PRIMARY KEY, table_name TEXT NOT NULL,
            fields_json TEXT NOT NULL, indexed_count INTEGER NOT NULL DEFAULT 0,
            table_version INTEGER NOT NULL, is_stale INTEGER NOT NULL DEFAULT 0,
            updated_at TEXT DEFAULT CURRENT_TIMESTAMP)"""
        )
        db.execute(
            """CREATE TABLE IF NOT EXISTS dataset_tables(
            id TEXT PRIMARY KEY, dataset_id TEXT NOT NULL, name TEXT NOT NULL,
            display_name TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '',
            modality TEXT NOT NULL DEFAULT 'structured',
            storage_table TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'active',
            created_at TEXT DEFAULT CURRENT_TIMESTAMP, updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
            UNIQUE(dataset_id,name))"""
        )
        db.execute(
            """CREATE TABLE IF NOT EXISTS schema_definitions(
            id TEXT PRIMARY KEY, table_id TEXT NOT NULL, version INTEGER NOT NULL,
            fields_json TEXT NOT NULL, change_note TEXT NOT NULL DEFAULT '',
            created_at TEXT DEFAULT CURRENT_TIMESTAMP,
            UNIQUE(table_id,version))"""
        )
        ensure_job_schema(db)
        stat_columns = {row["name"] for row in db.execute("PRAGMA table_info(dataset_stats)")}
        if "scene_counts_json" not in stat_columns:
            db.execute(
                "ALTER TABLE dataset_stats ADD COLUMN scene_counts_json TEXT NOT NULL DEFAULT '{}'"
            )
        yield db


def storage():
    root = Path(get_settings().asset_root) / "images"
    root.parent.mkdir(parents=True, exist_ok=True)
    return lancedb.connect(str(root))


def _mark_semantic_index_stale(dataset_id: str, db) -> None:
    db.execute(
        "UPDATE semantic_indexes SET is_stale=1, updated_at=CURRENT_TIMESTAMP WHERE dataset_id=?",
        (dataset_id,),
    )
    db.execute(
        "UPDATE fts_indexes SET is_stale=1, updated_at=CURRENT_TIMESTAMP WHERE dataset_id=?",
        (dataset_id,),
    )


def _features(image: Image.Image) -> list[float]:
    """Return a 192-dim, normalized color-histogram + spatial descriptor."""
    image = image.convert("RGB").resize((64, 64))
    pixels = list(image.getdata())

    # Global RGB histograms: 16 bins per channel (48 dimensions).
    histogram = [0.0] * 48
    for red, green, blue in pixels:
        histogram[red // 16] += 1
        histogram[16 + green // 16] += 1
        histogram[32 + blue // 16] += 1
    histogram = [v / len(pixels) for v in histogram]
    hist_norm = math.sqrt(sum(v * v for v in histogram)) or 1.0
    histogram = [math.sqrt(0.55) * v / hist_norm for v in histogram]

    # 4x4 spatial cells, each with RGB mean, RGB standard deviation and
    # a 3-bin luminance histogram (9 values per cell = 144 dimensions).
    spatial: list[float] = []
    cell_size = 16
    for cell_y in range(4):
        for cell_x in range(4):
            cell = [
                pixels[y * 64 + x]
                for y in range(cell_y * cell_size, (cell_y + 1) * cell_size)
                for x in range(cell_x * cell_size, (cell_x + 1) * cell_size)
            ]
            means = [sum(p[c] for p in cell) / len(cell) / 255 for c in range(3)]
            stds = [
                math.sqrt(sum((p[c] / 255 - means[c]) ** 2 for p in cell) / len(cell))
                for c in range(3)
            ]
            luminance = [0, 0, 0]
            for red, green, blue in cell:
                value = (0.299 * red + 0.587 * green + 0.114 * blue) / 256
                luminance[min(2, int(value * 3))] += 1
            spatial.extend(means)
            spatial.extend(stds)
            spatial.extend(v / len(cell) for v in luminance)
    spatial_norm = math.sqrt(sum(v * v for v in spatial)) or 1.0
    spatial = [math.sqrt(0.45) * v / spatial_norm for v in spatial]
    return histogram + spatial


def _distance(left: list[float], right: list[float]) -> float:
    return math.sqrt(sum((a - b) ** 2 for a, b in zip(left, right, strict=True)))


def _similarity(left: list[float], right: list[float]) -> dict[str, float]:
    color_distance = _distance(left[:48], right[:48])
    spatial_distance = _distance(left[48:], right[48:])
    color = max(0.0, min(100.0, (1 - color_distance / math.sqrt(1.1)) * 100))
    spatial = max(0.0, min(100.0, (1 - spatial_distance / math.sqrt(0.9)) * 100))
    combined_distance = math.sqrt(color_distance**2 + spatial_distance**2)
    combined = max(0.0, min(100.0, (1 - combined_distance / math.sqrt(2)) * 100))
    return {
        "similarity": round(combined, 1),
        "color_similarity": round(color, 1),
        "spatial_similarity": round(spatial, 1),
    }


def _dataset_table(dataset_id: str):
    db = storage()
    names = set(db.table_names())
    target = TABLE_PREFIX + dataset_id
    if target in names:
        return db.open_table(target)

    previous = "images_v2_" + dataset_id
    if previous in names:
        old = db.open_table(previous)
        new = db.create_table(target, schema=schema)
        old_rows = old.search().limit(None).to_list()
        migrated = [{**row, "tags": row.get("tags") or []} for row in old_rows]
        if migrated:
            new.add(migrated)
        db.drop_table(previous, ignore_missing=True)
        return new

    legacy = LEGACY_PREFIX + dataset_id
    if legacy in names:
        old = db.open_table(legacy)
        new = db.create_table(target, schema=schema)
        old_rows = old.search().select(
            ["id", "filename", "scene", "caption", "width", "height", "thumbnail", "original"]
        ).limit(None).to_list()
        migrated = []
        for row in old_rows:
            with Image.open(BytesIO(row["original"])) as source:
                feature = _features(ImageOps.exif_transpose(source).convert("RGB"))
            migrated.append({**row, "tags": [], "vector": feature})
        if migrated:
            new.add(migrated)
        return new

    return db.create_table(target, schema=schema)


def table(dataset_id: str, db=Depends(catalog)):
    row = db.execute("SELECT status FROM datasets WHERE id=?", (dataset_id,)).fetchone()
    if row is None or row["status"] in ("deleted", "deleting"):
        raise HTTPException(404, "数据集不存在")
    return _dataset_table(dataset_id)


def ensure_writable(dataset_id: str, db):
    row = db.execute("SELECT status FROM datasets WHERE id=?", (dataset_id,)).fetchone()
    if row is None or row["status"] in ("deleted", "deleting"):
        raise HTTPException(404, "数据集不存在")
    if row["status"] != "active":
        raise HTTPException(409, "数据集当前为只读状态，不能修改")


@router.get("")
def datasets(db=Depends(catalog)):
    result = []
    for row in db.execute("SELECT * FROM datasets WHERE status != 'deleted' ORDER BY rowid DESC"):
        item = dict(row)
        images = _dataset_table(item["id"])
        stat = db.execute(
            """SELECT record_count, storage_bytes, scene_counts_json
            FROM dataset_stats WHERE dataset_id=?""",
            (item["id"],),
        ).fetchone()
        if stat is None or (stat["record_count"] > 0 and stat["scene_counts_json"] == "{}"):
            # One-time backfill for datasets created before aggregate statistics existed.
            rows = images.search().select(["scene", "original"]).limit(None).to_arrow()
            scenes = Counter(rows["scene"].to_pylist())
            record_count = images.count_rows()
            storage_bytes = sum(len(value) for value in rows["original"].to_pylist() if value)
            db.execute(
                """INSERT INTO dataset_stats(
                dataset_id,record_count,storage_bytes,scene_counts_json)
                VALUES(?,?,?,?) ON CONFLICT(dataset_id) DO UPDATE SET
                record_count=excluded.record_count, storage_bytes=excluded.storage_bytes,
                scene_counts_json=excluded.scene_counts_json, updated_at=CURRENT_TIMESTAMP""",
                (item["id"], record_count, storage_bytes, json.dumps(scenes, ensure_ascii=False)),
            )
            db.commit()
        else:
            record_count = stat["record_count"]
            storage_bytes = stat["storage_bytes"]
            scenes = Counter(json.loads(stat["scene_counts_json"]))
        item["count"] = record_count
        item["partition_count"] = len(scenes)
        item["table_count"] = 1
        item["table"] = images.name
        item["storage_bytes"] = storage_bytes
        item["modalities"] = ["图片"] if item["count"] else []
        if item.get("status") == "archived":
            item["status"] = "已归档"
        else:
            item["status"] = "可用" if item["count"] else "空数据集"
        result.append(item)
    return result


@router.post("", status_code=201)
def create(data: Dataset, db=Depends(catalog)):
    key = uuid4().hex
    try:
        with db:
            db.execute(
                "INSERT INTO datasets(id,project,name,description,owner) VALUES(?,?,?,?,?)",
                (key, data.project, data.name, data.description, data.owner),
            )
            _dataset_table(key)
    except sqlite3.IntegrityError as exc:
        raise HTTPException(409, "同一项目下数据集名称已存在") from exc
    return {"id": key, **data.model_dump(), "status": "active"}


@router.patch("/{dataset_id}")
def update_dataset(dataset_id: str, data: DatasetUpdate, db=Depends(catalog)):
    current = db.execute(
        "SELECT * FROM datasets WHERE id=? AND status != 'deleted'", (dataset_id,)
    ).fetchone()
    if current is None:
        raise HTTPException(404, "数据集不存在")
    values = {
        key: value
        for key, value in data.model_dump(exclude_unset=True).items()
        if value is not None
    }
    if not values:
        return dict(current)
    assignments = ", ".join(f"{key}=?" for key in values)
    try:
        db.execute(
            f"UPDATE datasets SET {assignments}, updated=CURRENT_TIMESTAMP WHERE id=?",
            (*values.values(), dataset_id),
        )
        db.commit()
    except sqlite3.IntegrityError as exc:
        raise HTTPException(409, "同一项目下数据集名称已存在") from exc
    return dict(db.execute("SELECT * FROM datasets WHERE id=?", (dataset_id,)).fetchone())


@router.delete("/{dataset_id}", status_code=204)
def delete_dataset(dataset_id: str, db=Depends(catalog)):
    row = db.execute(
        "SELECT id FROM datasets WHERE id=? AND status != 'deleted'", (dataset_id,)
    ).fetchone()
    if row is None:
        raise HTTPException(404, "数据集不存在")
    images = _dataset_table(dataset_id)
    table_name = images.name
    db.execute(
        "UPDATE datasets SET status='deleting', updated=CURRENT_TIMESTAMP WHERE id=?",
        (dataset_id,),
    )
    db.commit()
    store = storage()
    for candidate in (table_name, "images_v2_" + dataset_id, LEGACY_PREFIX + dataset_id):
        store.drop_table(candidate, ignore_missing=True)
    semantic = db.execute(
        "SELECT table_name FROM semantic_indexes WHERE dataset_id=?", (dataset_id,)
    ).fetchone()
    if semantic:
        store.drop_table(semantic["table_name"], ignore_missing=True)
    db.execute("DELETE FROM semantic_indexes WHERE dataset_id=?", (dataset_id,))
    db.execute("DELETE FROM fts_indexes WHERE dataset_id=?", (dataset_id,))
    db.execute("DELETE FROM dataset_tags WHERE dataset_id=?", (dataset_id,))
    db.execute("DELETE FROM dataset_stats WHERE dataset_id=?", (dataset_id,))
    db.execute(
        """DELETE FROM schema_definitions WHERE table_id IN
        (SELECT id FROM dataset_tables WHERE dataset_id=?)""",
        (dataset_id,),
    )
    db.execute("DELETE FROM dataset_tables WHERE dataset_id=?", (dataset_id,))
    db.execute("DELETE FROM datasets WHERE id=?", (dataset_id,))
    db.commit()
    return Response(status_code=204)


@router.post("/{dataset_id}/archive")
def archive_dataset(dataset_id: str, db=Depends(catalog)):
    result = db.execute(
        """UPDATE datasets SET status='archived', updated=CURRENT_TIMESTAMP
        WHERE id=? AND status='active'""",
        (dataset_id,),
    )
    db.commit()
    if result.rowcount == 0:
        raise HTTPException(404, "可归档的数据集不存在")
    return {"id": dataset_id, "status": "archived"}


@router.post("/{dataset_id}/restore")
def restore_dataset(dataset_id: str, db=Depends(catalog)):
    result = db.execute(
        """UPDATE datasets SET status='active', updated=CURRENT_TIMESTAMP
        WHERE id=? AND status='archived'""",
        (dataset_id,),
    )
    db.commit()
    if result.rowcount == 0:
        raise HTTPException(404, "可恢复的数据集不存在")
    return {"id": dataset_id, "status": "active"}


@router.get("/{dataset_id}/tags")
def list_tags(dataset_id: str, db=Depends(catalog), images=Depends(table)):
    rows = db.execute(
        """SELECT name,category,color,source FROM dataset_tags
        WHERE dataset_id=? ORDER BY category,name""",
        (dataset_id,),
    ).fetchall()
    return [dict(row) for row in rows]


@router.post("/{dataset_id}/tags", status_code=201)
def create_tag(dataset_id: str, data: dict, db=Depends(catalog), images=Depends(table)):
    name = str(data.get("name", "")).strip()
    if not name or len(name) > 64:
        raise HTTPException(422, "标签名称不能为空且不能超过 64 个字符")
    category = str(data.get("category", "")).strip()[:64]
    color = str(data.get("color", "blue")).strip()[:24]
    db.execute(
        """INSERT OR IGNORE INTO dataset_tags
        (dataset_id,name,category,color,source) VALUES(?,?,?,?,?)""",
        (dataset_id, name, category, color, "manual"),
    )
    db.commit()
    row = db.execute(
        "SELECT name,category,color,source FROM dataset_tags WHERE dataset_id=? AND name=?",
        (dataset_id, name),
    ).fetchone()
    return dict(row)


def decode(file):
    raw = file.file.read(10 * 1024 * 1024 + 1)
    if len(raw) > 10 * 1024 * 1024:
        raise HTTPException(413, "单张图片不能超过 10 MB")
    try:
        with Image.open(BytesIO(raw), formats=["PNG", "JPEG", "WEBP"]) as src:
            if src.width * src.height > 24000000:
                raise HTTPException(413, "图片不能超过 2400 万像素")
            image = ImageOps.exif_transpose(src).convert("RGB")
    except (OSError, ValueError, Image.DecompressionBombError, SyntaxError) as exc:
        raise HTTPException(422, "请上传有效的 JPEG、PNG 或 WebP 图片") from exc
    return raw, image, _features(image)


@router.post("/{dataset_id}/images")
def ingest(
    file: UploadFile,
    scene: str = Form(max_length=80),
    tags: str = Form("[]", max_length=2000),
    caption: str = Form("", max_length=500),
    images=Depends(table),
    db=Depends(catalog),
):
    ensure_writable(images.name.removeprefix(TABLE_PREFIX), db)
    if not scene.strip():
        raise HTTPException(422, "请填写场景")
    try:
        parsed_tags = json.loads(tags)
        if (
            not isinstance(parsed_tags, list)
            or len(parsed_tags) > 30
            or any(not isinstance(tag, str) for tag in parsed_tags)
        ):
            raise ValueError("invalid tags")
        parsed_tags = list(dict.fromkeys(tag.strip() for tag in parsed_tags if tag.strip()))
        if any(len(tag) > 64 for tag in parsed_tags):
            raise ValueError("tag too long")
    except (ValueError, json.JSONDecodeError) as exc:
        raise HTTPException(422, "标签格式不正确") from exc
    raw, image, vector = decode(file)
    key = hashlib.sha256(raw).hexdigest()
    width, height = image.size
    image.thumbnail((480, 480))
    buf = BytesIO()
    image.save(buf, "JPEG", quality=85)
    row = dict(
        id=key,
        filename=file.filename,
        scene=scene.strip(),
        tags=parsed_tags,
        caption=caption.strip(),
        width=width,
        height=height,
        thumbnail=buf.getvalue(),
        original=raw,
        vector=vector,
    )
    with write_lock:
        images.checkout_latest()
        if images.count_rows(f"id = '{key}'"):
            return {"id": key, "duplicate": True}
        images.add([row])
        dataset_id = images.name.removeprefix(TABLE_PREFIX)
        stat = db.execute(
            "SELECT scene_counts_json FROM dataset_stats WHERE dataset_id=?", (dataset_id,)
        ).fetchone()
        scene_counts = Counter(json.loads(stat["scene_counts_json"])) if stat else Counter()
        scene_counts[scene.strip()] += 1
        db.execute(
            """INSERT INTO dataset_stats(
            dataset_id,record_count,storage_bytes,scene_counts_json)
            VALUES(?,1,?,?) ON CONFLICT(dataset_id) DO UPDATE SET
            record_count=record_count+1, storage_bytes=storage_bytes+excluded.storage_bytes,
            scene_counts_json=excluded.scene_counts_json, updated_at=CURRENT_TIMESTAMP""",
            (dataset_id, len(raw), json.dumps(scene_counts, ensure_ascii=False)),
        )
        for tag in parsed_tags:
            db.execute(
                "INSERT OR IGNORE INTO dataset_tags(dataset_id,name) VALUES(?,?)",
                (dataset_id, tag),
            )
        _mark_semantic_index_stale(dataset_id, db)
        db.commit()
    return {"id": key, "duplicate": False}


@router.get("/overview")
def overview(db=Depends(catalog)):
    rows = datasets(db)
    return {
        "dataset_count": len(rows),
        "record_count": sum(row["count"] for row in rows),
        "table_count": sum(row["table_count"] for row in rows),
        "storage_bytes": sum(row["storage_bytes"] for row in rows),
        "modality_counts": {"图片": sum(row["count"] for row in rows)},
        "scene_count": sum(row["partition_count"] for row in rows),
        "recent_datasets": rows[:8],
        "metrics_available": False,
        "metrics_note": "当前版本尚未接入检索请求与服务性能指标采集。",
    }


@router.get("/{dataset_id}")
def detail(dataset_id: str, images=Depends(table), db=Depends(catalog)):
    # Reuse the catalog aggregate; detail reads should not rescan every image row.
    datasets(db)
    stat = db.execute(
        "SELECT record_count, scene_counts_json FROM dataset_stats WHERE dataset_id=?",
        (dataset_id,),
    ).fetchone()
    scenes = Counter(json.loads(stat["scene_counts_json"])) if stat else Counter()
    return {
        "scenes": scenes,
        "count": stat["record_count"] if stat else 0,
        "partition_count": len(scenes),
        "version": images.version,
        "table": images.name,
        "feature_version": FEATURE_VERSION,
        "fields": {field.name: str(field.type) for field in schema},
    }


def _embedding_image(raw: bytes) -> tuple[bytes, str]:
    """Normalize accepted uploads to a provider-compatible JPEG under 3 MB."""
    try:
        with Image.open(BytesIO(raw)) as source:
            image = ImageOps.exif_transpose(source).convert("RGB")
            image.thumbnail((2048, 2048))
            output = BytesIO()
            image.save(output, "JPEG", quality=88, optimize=True)
            quality = 80
            while output.tell() > 2_900_000 and quality >= 55:
                output = BytesIO()
                image.save(output, "JPEG", quality=quality, optimize=True)
                quality -= 8
            if output.tell() > 2_900_000:
                raise HTTPException(413, "图片压缩后仍超过语义模型的 3 MB 限制")
            return output.getvalue(), "image/jpeg"
    except OSError as exc:
        raise HTTPException(422, "无法解析待生成语义向量的图片") from exc


def _rerank_candidates(
    query: dict[str, str],
    candidates: list[dict],
    images,
    provider,
) -> list[dict]:
    """Rerank a bounded candidate prefix using image thumbnails and metadata."""
    if not candidates:
        return candidates
    bounded = candidates[:provider.max_candidates]
    image_ids = [
        str(item["id"]) for item in bounded
        if len(str(item.get("id", ""))) == 64
        and all(char in "0123456789abcdef" for char in str(item["id"]))
    ]
    thumbnails = {}
    if image_ids:
        predicate = "id IN (" + ",".join("'" + image_id + "'" for image_id in image_ids) + ")"
        rows = images.search().where(predicate).select(["id", "thumbnail"]).limit(
            len(image_ids)
        ).to_list()
        thumbnails = {
            row["id"]: row.get("thumbnail") for row in rows if row.get("thumbnail")
        }

    documents = []
    for item in bounded:
        parts = [
            "Filename: " + str(item.get("filename") or ""),
            "Scene: " + str(item.get("scene") or ""),
            "Tags: " + ", ".join(item.get("tags") or []),
            "Caption: " + str(item.get("caption") or ""),
        ]
        document = {"text": "\\n".join(part for part in parts if part.strip())}
        thumbnail = thumbnails.get(str(item.get("id")))
        if thumbnail:
            document["image"] = (
                "data:image/jpeg;base64," + base64.b64encode(thumbnail).decode("ascii")
            )
        documents.append(document)

    scores = provider.score(query, documents)
    if len(scores) != len(bounded):
        raise RerankerProviderError("Reranker returned an unexpected score count")
    reranked = [
        item | {
            "rerank_score": round(float(score), 6),
            "rerank_rank": rank,
            "rerank_model": provider.model,
            "rerank_applied": True,
        }
        for rank, (item, score) in enumerate(
            sorted(
                zip(bounded, scores, strict=True),
                key=lambda pair: -float(pair[1]),
            ),
            start=1,
        )
    ]
    remaining = [
        item | {"rerank_applied": False}
        for item in candidates[provider.max_candidates:]
    ]
    return reranked + remaining


@router.get("/{dataset_id}/semantic-index")
def semantic_index_status(
    dataset_id: str, images=Depends(table), db=Depends(catalog)
):
    provider = get_embedding_provider()
    row = db.execute(
        "SELECT model,dimension,table_name,indexed_count,is_stale,updated_at "
        "FROM semantic_indexes WHERE dataset_id=?",
        (dataset_id,),
    ).fetchone()
    return {
        "enabled": provider is not None,
        "configured": provider is not None,
        "model": row["model"] if row else (provider.model if provider else None),
        "dimension": row["dimension"] if row else (provider.dimension if provider else None),
        "indexed_count": row["indexed_count"] if row else 0,
        "total_count": images.count_rows(),
        "updated_at": row["updated_at"] if row else None,
        "ready": bool(
            row and not row["is_stale"] and row["indexed_count"] == images.count_rows()
        ),
        "needs_rebuild": bool(
            row and (
                row["is_stale"] or row["indexed_count"] != images.count_rows()
                or (provider and (
                    row["model"] != provider.model or row["dimension"] != provider.dimension
                ))
            )
        ),
    }


@router.post("/{dataset_id}/semantic-index/rebuild", status_code=202)
def rebuild_dataset_semantic_index(
    dataset_id: str,
    batch_size: int = Query(16, ge=1, le=64),
    images=Depends(table),
    db=Depends(catalog),
):
    ensure_writable(dataset_id, db)
    provider = get_embedding_provider()
    if provider is None:
        raise HTTPException(
            503,
            "语义 Embedding Provider 未配置。请配置 SEMANTIC_EMBEDDING_ENABLED、"
            "SEMANTIC_EMBEDDING_API_KEY 等环境变量。",
        )
    result = create_job(
        db, dataset_id=dataset_id, model=provider.model, dimension=provider.dimension,
        total_count=images.count_rows(), source_version=images.version, batch_size=batch_size,
    )
    job = result["job"]
    return {
        "job_id": job["id"], "dataset_id": dataset_id, "status": job["status"],
        "created": result["created"], "total_count": job["total_count"],
        "processed_count": job["processed_count"],
        "message": "索引任务已提交" if result["created"] else "该数据集已有运行中的索引任务",
    }


@router.get("/{dataset_id}/semantic-index/jobs")
def semantic_index_jobs(
    dataset_id: str, limit: int = Query(20, ge=1, le=100),
    images=Depends(table), db=Depends(catalog),
):
    return list_jobs(db, dataset_id, limit)


@router.get("/{dataset_id}/semantic-index/jobs/{job_id}")
def semantic_index_job(dataset_id: str, job_id: str, images=Depends(table), db=Depends(catalog)):
    job = get_job(db, job_id)
    if job is None or job["dataset_id"] != dataset_id:
        raise HTTPException(404, "索引任务不存在")
    return job


@router.post("/{dataset_id}/semantic-index/jobs/{job_id}/cancel")
def cancel_semantic_index_job(
    dataset_id: str, job_id: str, images=Depends(table), db=Depends(catalog)
):
    job = get_job(db, job_id)
    if job is None or job["dataset_id"] != dataset_id:
        raise HTTPException(404, "索引任务不存在")
    return request_cancel(db, job_id)


@router.post("/{dataset_id}/semantic-index/jobs/{job_id}/retry")
def retry_semantic_index_job(
    dataset_id: str, job_id: str, images=Depends(table), db=Depends(catalog)
):
    job = get_job(db, job_id)
    if job is None or job["dataset_id"] != dataset_id:
        raise HTTPException(404, "索引任务不存在")
    result = retry_job(db, job_id)
    if result and result.get("error"):
        raise HTTPException(409, result["error"])
    return result


@router.get("/{dataset_id}/fts-index")
def fts_index_status(
    dataset_id: str, images=Depends(table), db=Depends(catalog)
):
    row = db.execute(
        """SELECT table_name,fields_json,indexed_count,table_version,is_stale,updated_at
        FROM fts_indexes WHERE dataset_id=?""",
        (dataset_id,),
    ).fetchone()
    current_version = images.version
    ready = bool(
        row
        and not row["is_stale"]
        and row["indexed_count"] == images.count_rows()
        and row["table_version"] == current_version
    )
    return {
        "ready": ready,
        "configured": row is not None,
        "fields": json.loads(row["fields_json"]) if row else [],
        "indexed_count": row["indexed_count"] if row else 0,
        "total_count": images.count_rows(),
        "table_version": row["table_version"] if row else None,
        "current_version": current_version,
        "needs_rebuild": bool(row and not ready),
        "updated_at": row["updated_at"] if row else None,
    }


@router.post("/{dataset_id}/fts-index/rebuild")
def rebuild_dataset_fts_index(
    dataset_id: str, images=Depends(table), db=Depends(catalog)
):
    ensure_writable(dataset_id, db)
    total_count = images.count_rows()
    if total_count == 0:
        raise HTTPException(409, "空数据集无需构建全文索引")
    fields = ["filename", "scene", "caption"]
    try:
        for field in fields:
            images.create_index(
                field,
                config=FTS(
                    base_tokenizer="ngram",
                    ngram_min_length=2,
                    ngram_max_length=3,
                    remove_stop_words=False,
                ),
                replace=True,
            )
    except Exception as exc:
        db.execute(
            """INSERT INTO fts_indexes(
            dataset_id,table_name,fields_json,indexed_count,table_version,is_stale)
            VALUES(?,?,?,?,?,1)
            ON CONFLICT(dataset_id) DO UPDATE SET
            is_stale=1,updated_at=CURRENT_TIMESTAMP""",
            (dataset_id, images.name, json.dumps(fields), 0, images.version),
        )
        db.commit()
        raise HTTPException(500, f"全文索引构建失败：{exc}") from exc

    db.execute(
        """INSERT INTO fts_indexes(
        dataset_id,table_name,fields_json,indexed_count,table_version,is_stale)
        VALUES(?,?,?,?,?,0)
        ON CONFLICT(dataset_id) DO UPDATE SET
        table_name=excluded.table_name,fields_json=excluded.fields_json,
        indexed_count=excluded.indexed_count,table_version=excluded.table_version,
        is_stale=0,updated_at=CURRENT_TIMESTAMP""",
        (
            dataset_id, images.name, json.dumps(fields),
            total_count, images.version,
        ),
    )
    db.commit()
    return {
        "dataset_id": dataset_id,
        "ready": True,
        "indexed_count": total_count,
        "fields": fields,
        "table_version": images.version,
    }


@router.get("/{dataset_id}/reranker")
def reranker_status(dataset_id: str, images=Depends(table)):
    try:
        provider = get_reranker_provider()
    except RerankerProviderError as exc:
        return {"enabled": True, "configured": False, "error": str(exc)}
    return {
        "enabled": provider is not None,
        "configured": provider is not None,
        "model": provider.model if provider else None,
        "max_candidates": provider.max_candidates if provider else 0,
        "instruction": provider.instruction if provider else None,
    }


@router.post("/{dataset_id}/search")
def search(
    dataset_id: str,
    file: UploadFile | None = None,
    q: str = Form("", max_length=100),
    scene: str = Form("", max_length=80),
    tags: str = Form("", max_length=1000),
    mode: str = Form("legacy", pattern="^(legacy|semantic|keyword|hybrid)$"),
    rerank: bool = Form(False),
    offset: int = Query(0, ge=0),
    limit: int = Query(24, ge=1, le=100),
    images=Depends(table),
    db=Depends(catalog),
):
    if mode in ("keyword", "hybrid"):
        if file:
            raise HTTPException(422, "关键词和混合检索暂不支持上传图片")
        if not q.strip():
            return []
        fts = db.execute(
            """SELECT indexed_count,table_version,is_stale FROM fts_indexes
            WHERE dataset_id=?""",
            (dataset_id,),
        ).fetchone()
        if (
            fts is None
            or fts["is_stale"]
            or fts["indexed_count"] != images.count_rows()
            or fts["table_version"] != images.version
        ):
            raise HTTPException(409, "全文索引尚未构建或已过期，请先构建/重建全文索引")

    filters = []
    if scene:
        filters.append("scene = '" + scene.replace("'", "''") + "'")
    if tags.strip():
        for tag in [value.strip() for value in tags.split(",") if value.strip()][:10]:
            filters.append("array_has(tags, '" + tag.replace("'", "''") + "')")
    filter_expression = " AND ".join(filters)

    if rerank and mode == "legacy":
        raise HTTPException(422, "Reranker 仅支持语义、全文关键词和混合检索")

    reranker = None
    if rerank:
        try:
            reranker = get_reranker_provider()
        except RerankerProviderError as exc:
            raise HTTPException(503, f"Reranker 配置错误：{exc}") from exc
        if reranker is None:
            raise HTTPException(503, "Reranker 尚未启用，请配置 RERANKER_ENABLED 和推理服务地址")

    if mode == "keyword":
        candidate_limit = min(max(limit * 5, 50), 500)
        lexical_query = images.search(
            q.strip(), query_type="fts",
            fts_columns=["filename", "scene", "caption"],
        )
        if filter_expression:
            lexical_query = lexical_query.where(filter_expression)
        lexical_rows = lexical_query.limit(candidate_limit).to_list()
        ranked = [{
            key: row.get(key)
            for key in ["id", "filename", "scene", "tags", "caption", "width", "height"]
        } | {
            "tags": row.get("tags") or [],
            "full_text_score": round(float(row.get("_score", 0.0)), 6),
        } for row in lexical_rows]
        results = reciprocal_rank_fusion({"full_text": ranked})
        if reranker:
            try:
                results = _rerank_candidates(
                    {"text": q.strip()}, results, images, reranker
                )
            except RerankerProviderError as exc:
                raise HTTPException(502, f"Reranker 调用失败：{exc}") from exc
        return results[offset:offset + limit]

    if mode in ("semantic", "hybrid"):
        if mode == "semantic" and not file and not q.strip():
            return []
        provider = get_embedding_provider()
        if provider is None:
            raise HTTPException(503, "语义检索未配置 Embedding Provider")
        index = db.execute(
            "SELECT model,dimension,table_name,indexed_count,is_stale FROM semantic_indexes "
            "WHERE dataset_id=?",
            (dataset_id,),
        ).fetchone()
        if index is None or index["indexed_count"] == 0:
            raise HTTPException(409, "当前数据集尚未构建语义索引，请先构建语义索引")
        if index["model"] != provider.model or index["dimension"] != provider.dimension:
            raise HTTPException(409, "当前 Embedding 模型配置与索引不一致，请重新构建语义索引")
        if index["is_stale"] or index["indexed_count"] != images.count_rows():
            raise HTTPException(409, "数据集内容已变化或索引不完整，请先重建语义索引")
        query_image = None
        try:
            if file:
                raw, _, _ = decode(file)
                normalized, mime_type = _embedding_image(raw)
                query_image = {
                    "image": "data:" + mime_type + ";base64,"
                    + base64.b64encode(normalized).decode("ascii")
                }
                query_vector = provider.embed_images([(normalized, mime_type)])[0]
            else:
                query_vector = provider.embed_text(q.strip())
        except (EmbeddingProviderError, ValueError) as exc:
            raise HTTPException(502, f"语义查询向量生成失败：{exc}") from exc

        candidate_limit = min(max(limit * 5, 50), 500)
        semantic_table = storage().open_table(index["table_name"])
        vector_query = semantic_table.search(query_vector)
        if filter_expression:
            vector_query = vector_query.where(filter_expression)
        vector_rows = vector_query.limit(candidate_limit).to_list()
        vector_ranked = []
        for row in vector_rows:
            distance = float(row.get("_distance", 0.0))
            vector_ranked.append({
                key: row.get(key)
                for key in ["id", "filename", "scene", "tags", "caption", "width", "height"]
            } | {
                "semantic_distance": round(distance, 6),
                "semantic_score": round(1.0 / (1.0 + max(distance, 0.0)), 6),
            })
        if mode == "semantic":
            results = [
                item | {"retrieval_mode": "semantic", "retrieval_sources": ["vector"]}
                for item in vector_ranked
            ]
            if reranker:
                try:
                    results = _rerank_candidates(
                        query_image or {"text": q.strip()}, results, images, reranker
                    )
                except RerankerProviderError as exc:
                    raise HTTPException(502, f"Reranker 调用失败：{exc}") from exc
            return results[offset:offset + limit]

        lexical_query = images.search(
            q.strip(), query_type="fts",
            fts_columns=["filename", "scene", "caption"],
        )
        if filter_expression:
            lexical_query = lexical_query.where(filter_expression)
        lexical_rows = lexical_query.limit(candidate_limit).to_list()
        lexical_ranked = [{
            key: row.get(key)
            for key in ["id", "filename", "scene", "tags", "caption", "width", "height"]
        } | {
            "tags": row.get("tags") or [],
            "full_text_score": round(float(row.get("_score", 0.0)), 6),
        } for row in lexical_rows]

        fused = reciprocal_rank_fusion({
            "vector": vector_ranked,
            "full_text": lexical_ranked,
        })
        if reranker:
            try:
                fused = _rerank_candidates(
                    {"text": q.strip()}, fused, images, reranker
                )
            except RerankerProviderError as exc:
                raise HTTPException(502, f"Reranker 调用失败：{exc}") from exc
        return fused[offset:offset + limit]

    reference_vector = decode(file)[2] if file else None
    if reference_vector:
        query = images.search(reference_vector).select(columns + ["vector"])
    else:
        query = images.search().select(columns)

    if filter_expression:
        query = query.where(filter_expression)
    if q.strip() and mode == "legacy":
        value = q.strip().lower().replace("'", "''")
        query = query.where(
            "(" + " OR ".join(
                f"strpos(lower({field}), '{value}') > 0"
                for field in ["filename", "caption", "scene"]
            ) + ")"
        )

    rows = query.offset(offset).limit(limit).to_list()
    results = []
    for row in rows:
        item = {key: row.get(key) for key in columns}
        item["tags"] = item.get("tags") or []
        if reference_vector:
            item.update(_similarity(reference_vector, row["vector"]))
            item["distance"] = round(_distance(reference_vector, row["vector"]), 5)
        results.append(item)
    return results


@router.patch("/{dataset_id}/images/{key}")
def update_image(
    dataset_id: str, key: str, data: ImageUpdate,
    images=Depends(table), db=Depends(catalog),
):
    ensure_writable(dataset_id, db)
    if len(key) != 64 or not all(char in "0123456789abcdef" for char in key):
        raise HTTPException(404, "图片不存在")
    changes = data.model_dump(exclude_unset=True)
    if not changes:
        raise HTTPException(422, "至少提供一个需要修改的字段")
    if "tags" in changes:
        tags = changes["tags"] or []
        if len(tags) > 30 or any(not tag.strip() or len(tag) > 64 for tag in tags):
            raise HTTPException(422, "标签最多 30 个，每个标签不能为空且不超过 64 个字符")
        changes["tags"] = list(dict.fromkeys(tag.strip() for tag in tags))
    if "scene" in changes and not (changes["scene"] or "").strip():
        raise HTTPException(422, "场景不能为空")
    if images.count_rows("id = '" + key + "'") == 0:
        raise HTTPException(404, "图片不存在")
    images.update(where="id = '" + key + "'", values=changes)
    for tag in changes.get("tags", []):
        db.execute(
            "INSERT OR IGNORE INTO dataset_tags(dataset_id,name) VALUES(?,?)",
            (dataset_id, tag),
        )
    _mark_semantic_index_stale(dataset_id, db)
    _refresh_stats(images, dataset_id, db)
    return {"id": key, **changes}


@router.post("/{dataset_id}/images/batch-update")
def batch_update_images(
    dataset_id: str, data: BatchImageUpdate,
    images=Depends(table), db=Depends(catalog),
):
    ensure_writable(dataset_id, db)
    changes = data.model_dump(exclude={"image_ids"}, exclude_unset=True)
    if not changes:
        raise HTTPException(422, "至少提供一个需要修改的字段")
    if "tags" in changes:
        tags = changes["tags"] or []
        if len(tags) > 30 or any(not tag.strip() or len(tag) > 64 for tag in tags):
            raise HTTPException(422, "标签最多 30 个，每个标签不能为空且不超过 64 个字符")
        changes["tags"] = list(dict.fromkeys(tag.strip() for tag in tags))
    if "scene" in changes and not (changes["scene"] or "").strip():
        raise HTTPException(422, "场景不能为空")
    safe_ids = [
        value for value in data.image_ids
        if len(value) == 64 and all(char in "0123456789abcdef" for char in value)
    ]
    updated = 0
    for image_id in safe_ids:
        if images.count_rows("id = '" + image_id + "'"):
            images.update(where="id = '" + image_id + "'", values=changes)
            updated += 1
    for tag in changes.get("tags", []):
        db.execute(
            "INSERT OR IGNORE INTO dataset_tags(dataset_id,name) VALUES(?,?)",
            (dataset_id, tag),
        )
    _mark_semantic_index_stale(dataset_id, db)
    _refresh_stats(images, dataset_id, db)
    return {"updated": updated}


@router.delete("/{dataset_id}/images/{key}", status_code=204)
def delete_image(dataset_id: str, key: str, images=Depends(table), db=Depends(catalog)):
    ensure_writable(dataset_id, db)
    if len(key) != 64 or not all(char in "0123456789abcdef" for char in key):
        raise HTTPException(404, "图片不存在")
    rows = images.search().where("id = '" + key + "'").select(["original"]).limit(1).to_list()
    if not rows:
        raise HTTPException(404, "图片不存在")
    deleted_bytes = len(rows[0]["original"] or b"")
    images.delete("id = '" + key + "'")
    _mark_semantic_index_stale(dataset_id, db)
    _refresh_stats(images, dataset_id, db, storage_delta=-deleted_bytes)
    return Response(status_code=204)


@router.post("/{dataset_id}/images/batch-delete")
def batch_delete_images(
    dataset_id: str, data: BatchImageDelete, images=Depends(table), db=Depends(catalog)
):
    ensure_writable(dataset_id, db)
    safe_ids = [
        value for value in data.image_ids
        if len(value) == 64 and all(char in "0123456789abcdef" for char in value)
    ]
    if not safe_ids:
        raise HTTPException(422, "没有有效的图片 ID")
    predicate = "id IN (" + ", ".join("'" + value + "'" for value in safe_ids) + ")"
    rows = images.search().where(predicate).select(["original"]).limit(None).to_list()
    if not rows:
        return {"deleted": 0}
    deleted_bytes = sum(len(row["original"] or b"") for row in rows)
    images.delete(predicate)
    _mark_semantic_index_stale(dataset_id, db)
    _refresh_stats(images, dataset_id, db, storage_delta=-deleted_bytes)
    return {"deleted": len(rows)}


def _refresh_stats(images, dataset_id: str, db, storage_delta: int = 0):
    rows = images.search().select(["scene"]).limit(None).to_list()
    scenes = Counter(row["scene"] for row in rows)
    stat = db.execute(
        "SELECT storage_bytes FROM dataset_stats WHERE dataset_id=?", (dataset_id,)
    ).fetchone()
    if stat is None:
        all_rows = images.search().select(["original"]).limit(None).to_list()
        storage_bytes = sum(len(row["original"] or b"") for row in all_rows)
    else:
        storage_bytes = max(0, stat["storage_bytes"] + storage_delta)
    db.execute(
        """INSERT INTO dataset_stats(dataset_id,record_count,storage_bytes,scene_counts_json)
        VALUES(?,?,?,?) ON CONFLICT(dataset_id) DO UPDATE SET
        record_count=excluded.record_count, storage_bytes=excluded.storage_bytes,
        scene_counts_json=excluded.scene_counts_json, updated_at=CURRENT_TIMESTAMP""",
        (dataset_id, len(rows), storage_bytes, json.dumps(scenes, ensure_ascii=False)),
    )
    db.commit()


@router.get("/{dataset_id}/images/{key}")
def preview(key: str, original: bool = False, images=Depends(table)):
    field = "original" if original else "thumbnail"
    if len(key) == 64 and all(c in "0123456789abcdef" for c in key):
        rows = images.search().where(f"id = '{key}'").select([field]).limit(1).to_list()
        if rows:
            data = rows[0][field]
            mime = Image.MIME[Image.open(BytesIO(data)).format]
            return Response(
                data,
                media_type=mime,
                headers={"X-Content-Type-Options": "nosniff"},
            )
    raise HTTPException(404, "图片不存在")
