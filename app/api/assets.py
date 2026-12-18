import hashlib
import sqlite3
from contextlib import closing
from io import BytesIO
from pathlib import Path
from threading import Lock
from uuid import uuid4

import lancedb
import pyarrow as pa
from fastapi import APIRouter, Depends, Form, HTTPException, Query, Response, UploadFile
from PIL import Image, ImageOps
from pydantic import BaseModel, ConfigDict, Field

from app.core.config import get_settings

router = APIRouter(prefix="/datasets", tags=["Image datasets"])
write_lock = Lock()
schema = pa.schema(
    [
        ("id", pa.string()),
        ("filename", pa.string()),
        ("scene", pa.string()),
        ("caption", pa.string()),
        ("width", pa.int32()),
        ("height", pa.int32()),
        ("thumbnail", pa.binary()),
        ("original", pa.binary()),
        ("vector", pa.list_(pa.float32(), 192)),
    ]
)
columns = schema.names[:6]


class Dataset(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    project: str = Field(min_length=1, max_length=80)
    name: str = Field(min_length=1, max_length=100)
    description: str = Field(default="", max_length=500)


def catalog():
    root = Path(get_settings().asset_root)
    root.mkdir(parents=True, exist_ok=True)
    with closing(sqlite3.connect(root / "catalog.sqlite", check_same_thread=False)) as db:
        db.row_factory = sqlite3.Row
        db.execute("""CREATE TABLE IF NOT EXISTS datasets(
        id TEXT PRIMARY KEY, project TEXT, name TEXT, description TEXT,
        created TEXT DEFAULT CURRENT_TIMESTAMP, UNIQUE(project,name))""")
        yield db


def storage():
    return lancedb.connect(str(Path(get_settings().asset_root) / "images"))


def table(dataset_id: str, db=Depends(catalog)):
    if not db.execute("SELECT 1 FROM datasets WHERE id=?", (dataset_id,)).fetchone():
        raise HTTPException(404, "数据集不存在")
    return storage().open_table("images_" + dataset_id)


@router.get("")
def datasets(db=Depends(catalog)):
    return [dict(row) for row in db.execute("SELECT * FROM datasets ORDER BY rowid DESC")]


@router.post("", status_code=201)
def create(data: Dataset, db=Depends(catalog)):
    key = uuid4().hex
    try:
        with db:
            db.execute(
                "INSERT INTO datasets(id,project,name,description) VALUES(?,?,?,?)",
                (key, data.project, data.name, data.description),
            )
            storage().create_table("images_" + key, schema=schema)
    except sqlite3.IntegrityError as exc:
        raise HTTPException(409, "同一项目下数据集名称已存在") from exc
    return {"id": key, **data.model_dump()}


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
    # Local visual baseline, independent of external model downloads.
    vector = [v / 255 for v in image.resize((8, 8)).tobytes()]
    return raw, image, vector


@router.post("/{dataset_id}/images")
def ingest(
    file: UploadFile,
    scene: str = Form(max_length=80),
    caption: str = Form("", max_length=500),
    images=Depends(table),
):
    if not scene.strip():
        raise HTTPException(422, "请填写场景")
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
    return {"id": key, "duplicate": False}


@router.get("/{dataset_id}")
def detail(images=Depends(table)):
    from collections import Counter

    scenes = Counter(images.search().select(["scene"]).limit(None).to_arrow()["scene"].to_pylist())
    return {
        "scenes": scenes,
        "count": sum(scenes.values()),
        "version": images.version,
        "table": images.name,
        "fields": {f.name: str(f.type) for f in schema},
    }


@router.post("/{dataset_id}/search")
def search(
    file: UploadFile | None = None,
    q: str = Form("", max_length=100),
    scene: str = Form("", max_length=80),
    offset: int = Query(0, ge=0),
    limit: int = Query(24, ge=1, le=100),
    images=Depends(table),
):
    query = images.search(decode(file)[2] if file else None).select(columns)
    filters = []
    if scene:
        filters.append("scene = '" + scene.replace("'", "''") + "'")
    if q.strip():
        value = q.strip().lower().replace("'", "''")
        filters.append(
            "("
            + " OR ".join(
                f"strpos(lower({field}), '{value}') > 0"
                for field in ["filename", "caption", "scene"]
            )
            + ")"
        )
    if filters:
        query = query.where(" AND ".join(filters))
    return query.offset(offset).limit(limit).to_list()


@router.get("/{dataset_id}/images/{key}")
def preview(key: str, original: bool = False, images=Depends(table)):
    field = "original" if original else "thumbnail"
    if len(key) == 64 and all(c in "0123456789abcdef" for c in key):
        rows = images.search().where(f"id = '{key}'").select([field]).limit(1).to_list()
        if rows:
            data = rows[0][field]
            mime = Image.MIME[Image.open(BytesIO(data)).format]
            return Response(data, media_type=mime, headers={"X-Content-Type-Options": "nosniff"})
    raise HTTPException(404, "图片不存在")
