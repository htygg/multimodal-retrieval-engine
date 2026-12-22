import sqlite3

from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.main import create_app


def test_dataset_table_and_schema_version_lifecycle(tmp_path, monkeypatch):
    monkeypatch.setattr(get_settings(), "asset_root", str(tmp_path))
    with TestClient(create_app()) as client:
        dataset = client.post(
            "/api/v1/datasets",
            json={"project": "schema-test", "name": "traffic"},
        )
        assert dataset.status_code == 201, dataset.text
        dataset_id = dataset.json()["id"]
        base = f"/api/v1/datasets/{dataset_id}/tables"

        created = client.post(
            base,
            json={
                "name": "media_assets",
                "display_name": "媒体资产",
                "description": "图片与视频资产元数据",
                "modality": "mixed",
                "storage_table": "images_v3_traffic",
            },
        )
        assert created.status_code == 201, created.text
        table_id = created.json()["id"]
        assert created.json()["display_name"] == "媒体资产"
        assert client.post(base, json={"name": "media_assets"}).status_code == 409

        listed = client.get(base)
        assert listed.status_code == 200
        assert listed.json()[0]["id"] == table_id
        assert listed.json()[0]["latest_schema_version"] is None

        schema_v1 = client.post(
            f"/api/v1/datasets/tables/{table_id}/schemas",
            json={
                "expected_version": 0,
                "change_note": "初始 Schema",
                "fields": [
                    {"name": "asset_id", "type": "string", "required": True},
                    {"name": "modality", "type": "string", "required": True},
                    {"name": "captured_at", "type": "timestamp"},
                    {"name": "embedding", "type": "vector"},
                ],
            },
        )
        assert schema_v1.status_code == 201, schema_v1.text
        assert schema_v1.json()["version"] == 1

        schema_v2 = client.post(
            f"/api/v1/datasets/tables/{table_id}/schemas",
            json={
                "expected_version": 1,
                "change_note": "增加业务场景字段",
                "fields": [
                    {"name": "asset_id", "type": "string", "required": True},
                    {"name": "modality", "type": "string", "required": True},
                    {"name": "scene", "type": "string"},
                ],
            },
        )
        assert schema_v2.status_code == 201, schema_v2.text
        assert schema_v2.json()["version"] == 2

        stale_write = client.post(
            f"/api/v1/datasets/tables/{table_id}/schemas",
            json={
                "expected_version": 1,
                "fields": [{"name": "asset_id", "type": "string"}],
            },
        )
        assert stale_write.status_code == 409

        history = client.get(f"/api/v1/datasets/tables/{table_id}/schemas")
        assert [item["version"] for item in history.json()] == [2, 1]
        old_schema = client.get(
            f"/api/v1/datasets/tables/{table_id}/schemas/1"
        )
        assert old_schema.status_code == 200
        assert old_schema.json()["fields"][0]["name"] == "asset_id"


def test_schema_rejects_duplicate_fields_and_unknown_types(tmp_path, monkeypatch):
    monkeypatch.setattr(get_settings(), "asset_root", str(tmp_path))
    with TestClient(create_app()) as client:
        dataset = client.post(
            "/api/v1/datasets", json={"project": "schema-test", "name": "invalid"}
        ).json()
        table = client.post(
            f"/api/v1/datasets/{dataset['id']}/tables",
            json={"name": "records"},
        ).json()
        endpoint = f"/api/v1/datasets/tables/{table['id']}/schemas"

        duplicate = client.post(
            endpoint,
            json={
                "expected_version": 0,
                "fields": [
                    {"name": "asset_id", "type": "string"},
                    {"name": "asset_id", "type": "integer"},
                ]
            },
        )
        assert duplicate.status_code == 422

        unknown_type = client.post(
            endpoint,
            json={
                "expected_version": 0,
                "fields": [{"name": "asset_id", "type": "varchar"}],
            },
        )
        assert unknown_type.status_code == 422


def test_table_endpoints_return_not_found_for_unknown_dataset(tmp_path, monkeypatch):
    monkeypatch.setattr(get_settings(), "asset_root", str(tmp_path))
    with TestClient(create_app()) as client:
        assert client.get("/api/v1/datasets/missing/tables").status_code == 404
        assert (
            client.post(
                "/api/v1/datasets/missing/tables", json={"name": "records"}
            ).status_code
            == 404
        )



def test_dataset_delete_cascades_logical_tables_and_schema_versions(tmp_path, monkeypatch):
    monkeypatch.setattr(get_settings(), "asset_root", str(tmp_path))
    with TestClient(create_app()) as client:
        dataset = client.post(
            "/api/v1/datasets",
            json={"project": "cascade-test", "name": "to-delete"},
        )
        assert dataset.status_code == 201, dataset.text
        dataset_id = dataset.json()["id"]
        created_table = client.post(
            f"/api/v1/datasets/{dataset_id}/tables",
            json={"name": "media_assets"},
        )
        assert created_table.status_code == 201, created_table.text
        table_id = created_table.json()["id"]

        schema = client.post(
            f"/api/v1/datasets/tables/{table_id}/schemas",
            json={
                "expected_version": 0,
                "fields": [{"name": "asset_id", "type": "string", "required": True}],
            },
        )
        assert schema.status_code == 201, schema.text

        deleted = client.delete(f"/api/v1/datasets/{dataset_id}")
        assert deleted.status_code == 204
        assert client.get(f"/api/v1/datasets/{dataset_id}/tables").status_code == 404
        assert client.get(f"/api/v1/datasets/tables/{table_id}").status_code == 404

    with sqlite3.connect(tmp_path / "catalog.sqlite") as db:
        assert db.execute(
            "SELECT COUNT(*) FROM dataset_tables WHERE dataset_id=?", (dataset_id,)
        ).fetchone()[0] == 0
        assert db.execute(
            "SELECT COUNT(*) FROM schema_definitions WHERE table_id=?", (table_id,)
        ).fetchone()[0] == 0



def test_schema_compatibility_analysis_reports_safe_and_breaking_changes(
    tmp_path, monkeypatch
):
    monkeypatch.setattr(get_settings(), "asset_root", str(tmp_path))
    with TestClient(create_app()) as client:
        dataset = client.post(
            "/api/v1/datasets",
            json={"project": "compat-test", "name": "schema-evolution"},
        ).json()
        table = client.post(
            f"/api/v1/datasets/{dataset['id']}/tables",
            json={"name": "media_assets"},
        ).json()
        endpoint = f"/api/v1/datasets/tables/{table['id']}/schemas"

        v1 = client.post(
            endpoint,
            json={
                "expected_version": 0,
                "fields": [
                    {"name": "asset_id", "type": "string", "required": True},
                    {"name": "score", "type": "integer"},
                ],
            },
        )
        assert v1.status_code == 201, v1.text

        v2 = client.post(
            endpoint,
            json={
                "expected_version": 1,
                "fields": [
                    {"name": "asset_id", "type": "string", "required": True},
                    {"name": "score", "type": "float"},
                    {"name": "caption", "type": "string"},
                ],
            },
        )
        assert v2.status_code == 201, v2.text

        compatible = client.get(
            f"{endpoint}/compatibility?from_version=1&to_version=2"
        )
        assert compatible.status_code == 200, compatible.text
        assert compatible.json()["compatible"] is True
        assert compatible.json()["breaking_change_count"] == 0
        assert {item["change"] for item in compatible.json()["changes"]} == {
            "type_changed",
            "added",
        }

        v3 = client.post(
            endpoint,
            json={
                "expected_version": 2,
                "fields": [
                    {"name": "asset_id", "type": "boolean", "required": True},
                    {"name": "new_required", "type": "string", "required": True},
                ],
            },
        )
        assert v3.status_code == 201, v3.text

        incompatible = client.get(
            f"{endpoint}/compatibility?from_version=2&to_version=3"
        )
        assert incompatible.status_code == 200, incompatible.text
        assert incompatible.json()["compatible"] is False
        assert incompatible.json()["breaking_change_count"] >= 3

        missing = client.get(
            f"{endpoint}/compatibility?from_version=1&to_version=99"
        )
        assert missing.status_code == 404
