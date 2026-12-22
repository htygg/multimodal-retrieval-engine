"""Logical DatasetTable and versioned SchemaDefinition catalog APIs.

This catalog stores platform metadata only. It deliberately does not create or
mutate physical LanceDB tables; storage provisioning is a separate lifecycle.
"""
import json
import re
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.api.assets import catalog

router = APIRouter(prefix="/datasets", tags=["Dataset tables and schemas"])

TABLE_NAME = re.compile(r"^[a-z][a-z0-9_]{1,62}$")
FIELD_NAME = re.compile(r"^[a-z][a-z0-9_]{0,62}$")
FIELD_TYPES = {
    "string",
    "text",
    "integer",
    "float",
    "boolean",
    "timestamp",
    "date",
    "json",
    "binary",
    "vector",
}


class DatasetTableCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    name: str = Field(min_length=2, max_length=63)
    display_name: str = Field(default="", max_length=100)
    description: str = Field(default="", max_length=500)
    modality: str = Field(
        default="structured",
        pattern="^(image|video|audio|text|structured|mixed)$",
    )
    storage_table: str = Field(default="", max_length=200)

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str) -> str:
        if not TABLE_NAME.fullmatch(value):
            raise ValueError("表名必须以小写字母开头，只能包含小写字母、数字和下划线")
        return value


class DatasetTableUpdate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    display_name: str | None = Field(default=None, max_length=100)
    description: str | None = Field(default=None, max_length=500)
    modality: str | None = Field(
        default=None,
        pattern="^(image|video|audio|text|structured|mixed)$",
    )
    status: str | None = Field(default=None, pattern="^(active|archived)$")


class SchemaField(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    name: str = Field(min_length=1, max_length=63)
    type: str
    required: bool = False
    description: str = Field(default="", max_length=500)
    default: str | int | float | bool | None = None
    constraints: dict = Field(default_factory=dict)

    @field_validator("name")
    @classmethod
    def validate_field_name(cls, value: str) -> str:
        if not FIELD_NAME.fullmatch(value):
            raise ValueError("字段名必须以小写字母开头，只能包含小写字母、数字和下划线")
        return value

    @field_validator("type")
    @classmethod
    def validate_field_type(cls, value: str) -> str:
        if value not in FIELD_TYPES:
            raise ValueError(f"不支持的字段类型：{value}")
        return value


class SchemaCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    fields: list[SchemaField] = Field(min_length=1, max_length=256)
    change_note: str = Field(default="", max_length=500)
    expected_version: int = Field(ge=0)

    @field_validator("fields")
    @classmethod
    def validate_unique_fields(cls, value: list[SchemaField]) -> list[SchemaField]:
        names = [item.name for item in value]
        if len(names) != len(set(names)):
            raise ValueError("Schema 字段名不能重复")
        return value


def _ensure_catalog(db) -> None:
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


def _dataset_exists(db, dataset_id: str) -> bool:
    return (
        db.execute("SELECT 1 FROM datasets WHERE id=?", (dataset_id,)).fetchone()
        is not None
    )


def _table_or_404(db, table_id: str):
    row = db.execute(
        """SELECT id,dataset_id,name,display_name,description,modality,
        storage_table,status,created_at,updated_at FROM dataset_tables WHERE id=?""",
        (table_id,),
    ).fetchone()
    if row is None:
        raise HTTPException(404, "数据表不存在")
    return row


def _schema_payload(row):
    return {
        "id": row["id"],
        "table_id": row["table_id"],
        "version": row["version"],
        "fields": json.loads(row["fields_json"]),
        "change_note": row["change_note"],
        "created_at": row["created_at"],
    }


@router.get("/{dataset_id}/tables")
def list_dataset_tables(dataset_id: str, db=Depends(catalog)):
    _ensure_catalog(db)
    if not _dataset_exists(db, dataset_id):
        raise HTTPException(404, "数据集不存在")
    rows = db.execute(
        """SELECT t.*, (SELECT COUNT(*) FROM schema_definitions s
        WHERE s.table_id=t.id) AS schema_version_count,
        (SELECT MAX(version) FROM schema_definitions s
        WHERE s.table_id=t.id) AS latest_schema_version
        FROM dataset_tables t WHERE dataset_id=? ORDER BY created_at,name""",
        (dataset_id,),
    ).fetchall()
    db.commit()
    return [dict(row) for row in rows]


@router.post("/{dataset_id}/tables", status_code=201)
def create_dataset_table(dataset_id: str, data: DatasetTableCreate, db=Depends(catalog)):
    _ensure_catalog(db)
    if not _dataset_exists(db, dataset_id):
        raise HTTPException(404, "数据集不存在")
    try:
        table_id = str(uuid4())
        db.execute(
            """INSERT INTO dataset_tables(
            id,dataset_id,name,display_name,description,modality,storage_table)
            VALUES(?,?,?,?,?,?,?)""",
            (
                table_id,
                dataset_id,
                data.name,
                data.display_name or data.name,
                data.description,
                data.modality,
                data.storage_table,
            ),
        )
        db.commit()
    except Exception as exc:
        db.rollback()
        if "UNIQUE constraint failed" in str(exc):
            raise HTTPException(409, "该数据集下已存在同名数据表") from exc
        raise
    return {
        "id": table_id,
        "dataset_id": dataset_id,
        **data.model_dump(),
        "display_name": data.display_name or data.name,
        "status": "active",
    }


@router.get("/tables/{table_id}")
def get_dataset_table(table_id: str, db=Depends(catalog)):
    _ensure_catalog(db)
    row = _table_or_404(db, table_id)
    db.execute("BEGIN IMMEDIATE")
    latest = db.execute(
        "SELECT MAX(version) AS version FROM schema_definitions WHERE table_id=?",
        (table_id,),
    ).fetchone()
    return dict(row) | {"latest_schema_version": latest["version"]}


@router.patch("/tables/{table_id}")
def update_dataset_table(table_id: str, data: DatasetTableUpdate, db=Depends(catalog)):
    _ensure_catalog(db)
    _table_or_404(db, table_id)
    updates = data.model_dump(exclude_unset=True)
    if not updates:
        raise HTTPException(422, "至少提供一个待修改字段")
    assignments = ", ".join(f"{key}=?" for key in updates)
    db.execute(
        f"UPDATE dataset_tables SET {assignments},updated_at=CURRENT_TIMESTAMP WHERE id=?",
        (*updates.values(), table_id),
    )
    db.commit()
    return dict(_table_or_404(db, table_id))


@router.get("/tables/{table_id}/schemas")
def list_schema_versions(table_id: str, db=Depends(catalog)):
    _ensure_catalog(db)
    _table_or_404(db, table_id)
    rows = db.execute(
        """SELECT id,table_id,version,fields_json,change_note,created_at
        FROM schema_definitions WHERE table_id=? ORDER BY version DESC""",
        (table_id,),
    ).fetchall()
    return [_schema_payload(row) for row in rows]


@router.post("/tables/{table_id}/schemas", status_code=201)
def create_schema_version(table_id: str, data: SchemaCreate, db=Depends(catalog)):
    _ensure_catalog(db)
    _table_or_404(db, table_id)
    latest = db.execute(
        "SELECT MAX(version) AS version FROM schema_definitions WHERE table_id=?",
        (table_id,),
    ).fetchone()["version"]
    current_version = latest or 0
    if data.expected_version != current_version:
        raise HTTPException(
            409,
            f"Schema 版本已变化，当前版本为 {current_version}，请刷新后重试",
        )
    version = current_version + 1
    schema_id = str(uuid4())
    fields = [item.model_dump() for item in data.fields]
    db.execute(
        """INSERT INTO schema_definitions(
        id,table_id,version,fields_json,change_note) VALUES(?,?,?,?,?)""",
        (
            schema_id,
            table_id,
            version,
            json.dumps(fields, ensure_ascii=False),
            data.change_note,
        ),
    )
    db.commit()
    return {
        "id": schema_id,
        "table_id": table_id,
        "version": version,
        "fields": fields,
        "change_note": data.change_note,
    }



def _compare_schema_fields(source_fields: list[dict], target_fields: list[dict]) -> dict:
    source = {item["name"]: item for item in source_fields}
    target = {item["name"]: item for item in target_fields}
    changes = []

    for name in sorted(source.keys() - target.keys()):
        changes.append({
            "field": name,
            "change": "removed",
            "breaking": True,
            "message": "目标版本删除了已有字段",
        })

    for name in sorted(target.keys() - source.keys()):
        field = target[name]
        breaking = bool(field.get("required") and field.get("default") is None)
        changes.append({
            "field": name,
            "change": "added",
            "breaking": breaking,
            "message": (
                "新增必填字段且未提供默认值，旧数据无法满足新定义"
                if breaking else "新增可选字段或提供了默认值"
            ),
        })

    for name in sorted(source.keys() & target.keys()):
        old = source[name]
        new = target[name]
        if old.get("type") != new.get("type"):
            widening = old.get("type") == "integer" and new.get("type") == "float"
            changes.append({
                "field": name,
                "change": "type_changed",
                "breaking": not widening,
                "message": (
                    "整数到浮点数属于安全扩宽"
                    if widening else "字段类型变化需要数据迁移或重新校验"
                ),
            })
        if not old.get("required") and new.get("required") and new.get("default") is None:
            changes.append({
                "field": name,
                "change": "required_tightened",
                "breaking": True,
                "message": "字段由可选改为必填且没有默认值",
            })
        if old.get("constraints", {}) != new.get("constraints", {}):
            changes.append({
                "field": name,
                "change": "constraints_changed",
                "breaking": False,
                "message": "字段约束发生变化，需结合实际数据评估",
                "manual_review": True,
            })

    breaking_count = sum(1 for item in changes if item["breaking"])
    review_count = sum(1 for item in changes if item.get("manual_review"))
    return {
        "compatible": breaking_count == 0,
        "breaking_change_count": breaking_count,
        "manual_review_count": review_count,
        "changes": changes,
    }


@router.get("/tables/{table_id}/schemas/compatibility")
def compare_schema_compatibility(
    table_id: str,
    from_version: int = Query(ge=1),
    to_version: int = Query(ge=1),
    db=Depends(catalog),
):
    _ensure_catalog(db)
    _table_or_404(db, table_id)
    if from_version == to_version:
        raise HTTPException(422, "源版本和目标版本不能相同")
    versions = db.execute(
        """SELECT version,fields_json FROM schema_definitions
        WHERE table_id=? AND version IN (?,?)""",
        (table_id, from_version, to_version),
    ).fetchall()
    by_version = {row["version"]: json.loads(row["fields_json"]) for row in versions}
    if from_version not in by_version or to_version not in by_version:
        raise HTTPException(404, "指定的 Schema 版本不存在")
    return {
        "table_id": table_id,
        "from_version": from_version,
        "to_version": to_version,
        **_compare_schema_fields(by_version[from_version], by_version[to_version]),
    }

@router.get("/tables/{table_id}/schemas/{version}")
def get_schema_version(table_id: str, version: int, db=Depends(catalog)):
    _ensure_catalog(db)
    _table_or_404(db, table_id)
    row = db.execute(
        """SELECT id,table_id,version,fields_json,change_note,created_at
        FROM schema_definitions WHERE table_id=? AND version=?""",
        (table_id, version),
    ).fetchone()
    if row is None:
        raise HTTPException(404, "Schema 版本不存在")
    return _schema_payload(row)
