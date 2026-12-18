"""Durable SQLite-backed semantic index jobs for the single-process app.

The worker is intentionally process-local in this phase. Job state and batch
checkpoints survive restarts; distributed claiming requires a shared queue/lease
backend and is outside this local deployment profile.
"""
from __future__ import annotations

import sqlite3
import threading
import time
from contextlib import closing
from pathlib import Path
from uuid import uuid4

import lancedb

from app.core.config import get_settings
from app.services.embeddings import EmbeddingProviderError, get_embedding_provider
from app.storage.semantic_store import semantic_schema, semantic_table_name

POLL_SECONDS = 1.0
MAX_RETRIES = 5
BASE_BACKOFF_SECONDS = 2.0


def _connect():
    root = Path(get_settings().asset_root)
    root.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(root / "catalog.sqlite", timeout=30)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA busy_timeout=30000")
    return db


def ensure_job_schema(db) -> None:
    db.execute(
        """CREATE TABLE IF NOT EXISTS semantic_index_jobs(
        id TEXT PRIMARY KEY,
        dataset_id TEXT NOT NULL,
        status TEXT NOT NULL,
        model TEXT NOT NULL,
        dimension INTEGER NOT NULL,
        table_name TEXT NOT NULL,
        batch_size INTEGER NOT NULL,
        total_count INTEGER NOT NULL,
        processed_count INTEGER NOT NULL DEFAULT 0,
        failed_count INTEGER NOT NULL DEFAULT 0,
        next_offset INTEGER NOT NULL DEFAULT 0,
        retry_count INTEGER NOT NULL DEFAULT 0,
        max_retries INTEGER NOT NULL DEFAULT 5,
        cancel_requested INTEGER NOT NULL DEFAULT 0,
        source_version INTEGER NOT NULL,
        last_error TEXT NOT NULL DEFAULT '',
        next_run_at REAL NOT NULL DEFAULT 0,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        started_at TEXT,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
        completed_at TEXT)"""
    )
    db.execute(
        "CREATE INDEX IF NOT EXISTS idx_semantic_jobs_claim "
        "ON semantic_index_jobs(status,next_run_at,created_at)"
    )
    db.commit()


def create_job(
    db,
    dataset_id: str,
    model: str,
    dimension: int,
    total_count: int,
    source_version: int,
    batch_size: int = 16,
) -> dict:
    active = db.execute(
        """SELECT * FROM semantic_index_jobs
        WHERE dataset_id=? AND status IN ('queued','running','retrying')
        ORDER BY created_at DESC LIMIT 1""",
        (dataset_id,),
    ).fetchone()
    if active:
        return {"job": dict(active), "created": False}
    job_id = uuid4().hex
    table_name = semantic_table_name(dataset_id, model, dimension)
    db.execute(
        """INSERT INTO semantic_index_jobs(
        id,dataset_id,status,model,dimension,table_name,batch_size,total_count,
        source_version,max_retries,next_run_at)
        VALUES(?,?, 'queued', ?,?,?,?,?,?,?,?)""",
        (
            job_id, dataset_id, model, dimension, table_name, batch_size,
            total_count, source_version, MAX_RETRIES, time.time(),
        ),
    )
    db.commit()
    return {
        "job": dict(db.execute(
            "SELECT * FROM semantic_index_jobs WHERE id=?", (job_id,)
        ).fetchone()),
        "created": True,
    }


def get_job(db, job_id: str):
    row = db.execute(
        "SELECT * FROM semantic_index_jobs WHERE id=?", (job_id,)
    ).fetchone()
    return dict(row) if row else None


def list_jobs(db, dataset_id: str, limit: int = 20):
    rows = db.execute(
        """SELECT * FROM semantic_index_jobs WHERE dataset_id=?
        ORDER BY rowid DESC LIMIT ?""",
        (dataset_id, limit),
    ).fetchall()
    return [dict(row) for row in rows]


def request_cancel(db, job_id: str):
    row = db.execute(
        "SELECT status FROM semantic_index_jobs WHERE id=?", (job_id,)
    ).fetchone()
    if row is None:
        return None
    if row["status"] in ("completed", "failed", "cancelled"):
        return dict(row)
    db.execute(
        """UPDATE semantic_index_jobs SET cancel_requested=1,
        status=CASE WHEN status='queued' THEN 'cancelled' ELSE status END,
        updated_at=CURRENT_TIMESTAMP WHERE id=?""",
        (job_id,),
    )
    db.commit()
    return get_job(db, job_id)


def retry_job(db, job_id: str):
    row = db.execute(
        "SELECT * FROM semantic_index_jobs WHERE id=?", (job_id,)
    ).fetchone()
    if row is None:
        return None
    if row["status"] not in ("failed", "cancelled"):
        return {"error": "只有失败或已取消的任务可以重新执行"}
    active = db.execute(
        """SELECT id FROM semantic_index_jobs
        WHERE dataset_id=? AND id<>? AND status IN ('queued','running','retrying')
        LIMIT 1""",
        (row["dataset_id"], job_id),
    ).fetchone()
    if active:
        return {"error": "该数据集已有运行中的索引任务"}
    if row["status"] == "cancelled":
        # Cancellation removes the partial staging table; a retry must restart
        # from the beginning with a fresh table instead of resuming a lost offset.
        table_name = semantic_table_name(row["dataset_id"], row["model"], row["dimension"])
        db.execute(
            """UPDATE semantic_index_jobs SET status='queued',cancel_requested=0,
            table_name=?,processed_count=0,next_offset=0,failed_count=0,
            retry_count=0,last_error='',next_run_at=?,updated_at=CURRENT_TIMESTAMP
            WHERE id=?""",
            (table_name, time.time(), job_id),
        )
    else:
        # Failed jobs retain their staging table and committed batch checkpoint.
        db.execute(
            """UPDATE semantic_index_jobs SET status='queued',cancel_requested=0,
            retry_count=0,last_error='',next_run_at=?,updated_at=CURRENT_TIMESTAMP
            WHERE id=?""",
            (time.time(), job_id),
        )
    db.commit()
    return get_job(db, job_id)

def _claim_job(db):
    row = db.execute(
        """SELECT * FROM semantic_index_jobs
        WHERE status IN ('queued','retrying') AND next_run_at<=?
        ORDER BY next_run_at,created_at LIMIT 1""",
        (time.time(),),
    ).fetchone()
    if row is None:
        return None
    changed = db.execute(
        """UPDATE semantic_index_jobs SET status='running',
        started_at=COALESCE(started_at,CURRENT_TIMESTAMP),
        updated_at=CURRENT_TIMESTAMP
        WHERE id=? AND status IN ('queued','retrying')""",
        (row["id"],),
    ).rowcount
    db.commit()
    if not changed:
        return None
    return get_job(db, row["id"])


def _update_job(db, job_id: str, **values):
    if values.get("completed_at") == "__now__":
        values["completed_at"] = time.strftime("%Y-%m-%d %H:%M:%S", time.gmtime())
    assignments = ", ".join(f"{key}=?" for key in values)
    db.execute(
        f"UPDATE semantic_index_jobs SET {assignments},updated_at=CURRENT_TIMESTAMP WHERE id=?",
        (*values.values(), job_id),
    )
    db.commit()


def _cleanup_staging(uri: str, table_name: str):
    lancedb.connect(uri).drop_table(table_name, ignore_missing=True)


def process_one_job() -> bool:
    """Process at most one batch; return True when a job was claimed."""
    from app.api.assets import TABLE_PREFIX, _embedding_image

    settings = get_settings()
    with closing(_connect()) as db:
        ensure_job_schema(db)
        job = _claim_job(db)
    if job is None:
        return False

    uri = str(Path(settings.asset_root) / "images")
    try:
        provider = get_embedding_provider()
        if provider is None:
            raise EmbeddingProviderError("Embedding Provider 未配置")
        if provider.model != job["model"] or provider.dimension != job["dimension"]:
            raise EmbeddingProviderError("模型配置已变化，请创建新的索引任务")

        with closing(_connect()) as db:
            cancelled = db.execute(
                "SELECT cancel_requested FROM semantic_index_jobs WHERE id=?",
                (job["id"],),
            ).fetchone()
            if cancelled and cancelled["cancel_requested"]:
                _cleanup_staging(uri, job["table_name"])
                _update_job(db, job["id"], status="cancelled", completed_at="__now__")
                return True

            dataset = db.execute(
                "SELECT status FROM datasets WHERE id=?", (job["dataset_id"],)
            ).fetchone()
            if dataset is None or dataset["status"] != "active":
                raise RuntimeError("数据集不存在或当前不可写")

        store = lancedb.connect(uri)
        dataset_table = store.open_table(TABLE_PREFIX + job["dataset_id"])
        if dataset_table.version != job["source_version"]:
            raise RuntimeError("数据集在索引构建期间发生变化，请重新创建索引任务")

        start = job["next_offset"]
        names = set(store.table_names())
        if job["table_name"] not in names:
            semantic_table = store.create_table(
                job["table_name"], schema=semantic_schema(job["dimension"])
            )
        else:
            semantic_table = store.open_table(job["table_name"])

        rows = (
            dataset_table.search()
            .select(["id", "filename", "scene", "tags", "caption", "width", "height", "original"])
            .offset(start)
            .limit(job["batch_size"])
            .to_list()
        )
        if rows:
            vectors = provider.embed_images([_embedding_image(row["original"]) for row in rows])
            if len(vectors) != len(rows):
                raise EmbeddingProviderError("Embedding 返回向量数量与图片数量不一致")
            batch = []
            for source, vector in zip(rows, vectors, strict=True):
                if len(vector) != job["dimension"]:
                    raise EmbeddingProviderError("Embedding 向量维度与配置不一致")
                batch.append({
                    "id": source["id"],
                    "vector": vector,
                    "filename": source["filename"] or "",
                    "scene": source["scene"] or "",
                    "tags": source["tags"] or [],
                    "caption": source["caption"] or "",
                    "width": source["width"],
                    "height": source["height"],
                })

            # Make a retried batch idempotent if the process crashed after LanceDB
            # accepted the write but before the SQLite checkpoint was committed.
            ids = [item["id"] for item in batch]
            predicate = "id IN (" + ",".join("'" + value + "'" for value in ids) + ")"
            semantic_table.delete(predicate)
            semantic_table.add(batch)

            with closing(_connect()) as db:
                _update_job(
                    db, job["id"],
                    processed_count=start + len(rows),
                    next_offset=start + len(rows),
                    failed_count=0,
                    retry_count=0,
                    last_error="",
                    status="queued",
                    next_run_at=time.time(),
                )
            return True

        if dataset_table.version != job["source_version"]:
            raise RuntimeError("数据集在索引构建期间发生变化，请重新创建索引任务")

        with closing(_connect()) as db:
            previous = db.execute(
                "SELECT table_name FROM semantic_indexes WHERE dataset_id=?",
                (job["dataset_id"],),
            ).fetchone()
            db.execute(
                """INSERT INTO semantic_indexes(
                dataset_id,model,dimension,table_name,indexed_count,is_stale)
                VALUES(?,?,?,?,?,0) ON CONFLICT(dataset_id) DO UPDATE SET
                model=excluded.model,dimension=excluded.dimension,
                table_name=excluded.table_name,indexed_count=excluded.indexed_count,
                is_stale=0,updated_at=CURRENT_TIMESTAMP""",
                (
                    job["dataset_id"], job["model"], job["dimension"],
                    job["table_name"], job["processed_count"],
                ),
            )
            _update_job(
                db, job["id"], status="completed",
                completed_at="__now__", last_error="",
            )
        if previous and previous["table_name"] != job["table_name"]:
            try:
                store.drop_table(previous["table_name"], ignore_missing=True)
            except Exception:
                # The active pointer is already committed; cleanup can be retried later.
                pass
        return True

    except Exception as exc:
        with closing(_connect()) as db:
            current = get_job(db, job["id"])
            retries = current["retry_count"] + 1
            if retries <= current["max_retries"]:
                delay = min(300.0, BASE_BACKOFF_SECONDS * (2 ** (retries - 1)))
                _update_job(
                    db, job["id"], status="retrying", retry_count=retries,
                    failed_count=current["failed_count"] + 1,
                    last_error=str(exc)[:2000], next_run_at=time.time() + delay,
                )
            else:
                _update_job(
                    db, job["id"], status="failed", retry_count=retries,
                    failed_count=current["failed_count"] + 1,
                    last_error=str(exc)[:2000],
                )
        return True


class SemanticIndexWorker:
    def __init__(self):
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None

    def start(self):
        if self._thread and self._thread.is_alive():
            return
        with closing(_connect()) as db:
            ensure_job_schema(db)
            db.execute(
                "UPDATE semantic_index_jobs SET status='queued',updated_at=CURRENT_TIMESTAMP "
                "WHERE status='running'"
            )
            db.commit()
        self._stop.clear()
        self._thread = threading.Thread(
            target=self._run, name="semantic-index-worker", daemon=True
        )
        self._thread.start()

    def _run(self):
        while not self._stop.is_set():
            try:
                worked = process_one_job()
            except Exception:
                worked = False
            if not worked:
                self._stop.wait(POLL_SECONDS)

    def stop(self):
        self._stop.set()
        if self._thread:
            self._thread.join(timeout=10)
