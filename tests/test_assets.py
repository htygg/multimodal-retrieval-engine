import sqlite3
from io import BytesIO

import lancedb
import pyarrow as pa
from fastapi.testclient import TestClient
from PIL import Image

from app.core.config import get_settings
from app.main import create_app


def picture(color):
    stream = BytesIO()
    Image.new("RGB", (40, 30), color).save(stream, "PNG")
    return {"file": ("test.png", stream.getvalue(), "image/png")}


def test_assets(tmp_path, monkeypatch):
    monkeypatch.setattr(get_settings(), "asset_root", str(tmp_path))
    url = "/api/v1/datasets"
    with TestClient(create_app()) as c:
        data = {"project": "test", "name": "road"}
        ds = c.post(url, json=data).json()
        assert c.post(url, json=data).status_code == 409
        path = url + "/" + ds["id"]
        assert c.get(path).json()["count"] == 0
        for color in ["red", "blue", "red"]:
            res = c.post(
                path + "/images", files=picture(color), data={"scene": "街道", "caption": color}
            )
            assert res.status_code == 200, res.text
        assert res.json()["duplicate"]
        assert (
            c.post(
                path + "/images", files={"file": ("bad", b"bad")}, data={"scene": "x"}
            ).status_code
            == 422
        )
        assert c.get(path).json()["scenes"] == {"街道": 2}
        # A unique image in another scene updates the persisted aggregate once.
        added = c.post(
            path + "/images", files=picture("green"), data={"scene": "郊区", "caption": "green"}
        )
        assert added.status_code == 200 and not added.json()["duplicate"]
        listed = next(row for row in c.get(url).json() if row["id"] == ds["id"])
        assert listed["count"] == 3
        assert listed["partition_count"] == 2
        assert listed["storage_bytes"] > 0
        assert listed["table_count"] == 1
        assert listed["modalities"] == ["图片"]
        assert listed["status"] == "可用"
        assert (
            c.post(path + "/search", data={"q": "RED", "scene": "街道"}).json()[0]["caption"]
            == "red"
        )
        assert c.post(path + "/search", data={"q": "' OR 1=1 --"}).json() == []
        hits = c.post(path + "/search", files=picture("blue")).json()
        assert hits[0]["caption"] == "blue"
        assert 0 <= hits[0]["similarity"] <= 100
        assert 0 <= hits[0]["color_similarity"] <= 100
        assert 0 <= hits[0]["spatial_similarity"] <= 100
        image = "/images/" + hits[0]["id"]
        assert c.get(path + image).headers["content-type"] == "image/jpeg"
        assert c.get(path + image + "?original=true").content == picture("blue")["file"][1]
        other = c.post(url, json=dict(data, project="other")).json()
        assert c.get(url + "/" + other["id"] + image).status_code == 404
        overview = c.get(url + "/overview")
        assert overview.status_code == 200, overview.text
        metrics = overview.json()
        assert metrics["dataset_count"] == 2
        assert metrics["record_count"] == 3
        assert metrics["table_count"] == 2
        assert metrics["scene_count"] == 2
        assert metrics["storage_bytes"] > 0
        assert metrics["metrics_available"] is False
    with TestClient(create_app()) as c:
        assert len(c.get(url).json()) == 2
        assert len(c.post(path + "/search?offset=1").json()) == 2



def test_catalog_stats_schema_migration(tmp_path, monkeypatch):
    monkeypatch.setattr(get_settings(), "asset_root", str(tmp_path))
    # Simulate a catalog created by the previous release, before scene_counts_json.
    with sqlite3.connect(tmp_path / "catalog.sqlite") as db:
        db.execute(
            """CREATE TABLE datasets(
            id TEXT PRIMARY KEY, project TEXT, name TEXT, description TEXT,
            created TEXT DEFAULT CURRENT_TIMESTAMP, UNIQUE(project,name))"""
        )
        db.execute(
            """CREATE TABLE dataset_stats(
            dataset_id TEXT PRIMARY KEY, record_count INTEGER NOT NULL,
            storage_bytes INTEGER NOT NULL, updated_at TEXT DEFAULT CURRENT_TIMESTAMP)"""
        )

    with TestClient(create_app()) as client:
        created = client.post(
            "/api/v1/datasets", json={"project": "legacy", "name": "migrated"}
        )
        assert created.status_code == 201, created.text
        dataset_id = created.json()["id"]
        uploaded = client.post(
            f"/api/v1/datasets/{dataset_id}/images",
            files=picture("purple"),
            data={"scene": "legacy-scene"},
        )
        assert uploaded.status_code == 200, uploaded.text
        overview = client.get("/api/v1/datasets/overview")
        assert overview.status_code == 200, overview.text
        assert overview.json()["record_count"] == 1
        row = client.get("/api/v1/datasets").json()[0]
        assert row["partition_count"] == 1



def test_dataset_lifecycle_and_image_tags(tmp_path, monkeypatch):
    monkeypatch.setattr(get_settings(), "asset_root", str(tmp_path))
    url = "/api/v1/datasets"
    with TestClient(create_app()) as client:
        created = client.post(
            url, json={"project": "vision", "name": "traffic", "description": "initial"}
        )
        assert created.status_code == 201, created.text
        dataset_id = created.json()["id"]
        path = url + "/" + dataset_id

        renamed = client.patch(
            path, json={"name": "traffic-v2", "description": "updated", "owner": "tester"}
        )
        assert renamed.status_code == 200, renamed.text
        assert renamed.json()["name"] == "traffic-v2"
        assert renamed.json()["owner"] == "tester"

        uploaded = client.post(
            path + "/images",
            files=picture("orange"),
            data={"scene": "vehicle", "tags": '["car","daytime"]', "caption": "orange car"},
        )
        assert uploaded.status_code == 200, uploaded.text
        image_id = uploaded.json()["id"]
        assert {row["name"] for row in client.get(path + "/tags").json()} >= {"car", "daytime"}

        searched = client.post(path + "/search", data={"tags": "car"}).json()
        assert len(searched) == 1
        assert searched[0]["tags"] == ["car", "daytime"]

        edited = client.patch(
            path + "/images/" + image_id,
            json={"scene": "night_road", "tags": ["car", "night"], "caption": "night car"},
        )
        assert edited.status_code == 200, edited.text
        tagged = client.post(path + "/search", data={"tags": "night"}).json()
        assert tagged[0]["scene"] == "night_road"

        batch = client.post(
            path + "/images/batch-update",
            json={"image_ids": [image_id], "tags": ["reviewed", "high_quality"]},
        )
        assert batch.status_code == 200 and batch.json()["updated"] == 1

        archived = client.post(path + "/archive")
        assert archived.status_code == 200
        blocked_upload = client.post(
            path + "/images", files=picture("purple"), data={"scene": "test"}
        )
        assert blocked_upload.status_code == 409
        assert client.post(path + "/restore").status_code == 200

        second_upload = client.post(
            path + "/images",
            files=picture("pink"),
            data={"scene": "vehicle", "tags": '["car"]'},
        )
        second_id = second_upload.json()["id"]
        batch_deleted = client.post(
            path + "/images/batch-delete", json={"image_ids": [second_id]}
        )
        assert batch_deleted.status_code == 200
        assert batch_deleted.json()["deleted"] == 1

        deleted_image = client.delete(path + "/images/" + image_id)
        assert deleted_image.status_code == 204
        assert client.get(path).json()["count"] == 0

        deleted_dataset = client.delete(path)
        assert deleted_dataset.status_code == 204
        assert all(row["id"] != dataset_id for row in client.get(url).json())
        assert client.get(path).status_code == 404



def test_v2_lance_table_migrates_to_tags_schema(tmp_path, monkeypatch):
    monkeypatch.setattr(get_settings(), "asset_root", str(tmp_path))
    url = "/api/v1/datasets"
    with TestClient(create_app()) as client:
        created = client.post(
            url, json={"project": "legacy", "name": "v2-assets"}
        ).json()
        dataset_id = created["id"]
        store = lancedb.connect(str(tmp_path / "images"))
        store.drop_table("images_v3_" + dataset_id, ignore_missing=True)
        old_schema = pa.schema(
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
        old_table = store.create_table("images_v2_" + dataset_id, schema=old_schema)
        raw = picture("cyan")["file"][1]
        old_table.add(
            [{
                "id": "a" * 64,
                "filename": "legacy.png",
                "scene": "legacy-scene",
                "caption": "legacy image",
                "width": 40,
                "height": 30,
                "thumbnail": raw,
                "original": raw,
                "vector": [0.0] * 192,
            }]
        )

        detail = client.get(url + "/" + dataset_id)
        assert detail.status_code == 200, detail.text
        results = client.post(url + "/" + dataset_id + "/search").json()
        assert len(results) == 1
        assert results[0]["filename"] == "legacy.png"
        assert results[0]["tags"] == []
        assert "tags" in detail.json()["fields"]
        assert "images_v2_" + dataset_id not in store.table_names()


def test_semantic_image_index_and_text_search(tmp_path, monkeypatch):
    from PIL import Image

    class FakeEmbeddingProvider:
        model = "fake-multimodal"
        dimension = 3

        def embed_images(self, items):
            vectors = []
            for raw, _mime in items:
                with Image.open(BytesIO(raw)) as image:
                    red, green, blue = image.convert("RGB").getpixel((0, 0))
                vectors.append([1.0, 0.0, 0.0] if red > blue else [0.0, 1.0, 0.0])
            return vectors

        def embed_text(self, text):
            return [1.0, 0.0, 0.0] if "car" in text.lower() else [0.0, 1.0, 0.0]

    from app.services.index_jobs import process_one_job

    monkeypatch.setattr(get_settings(), "asset_root", str(tmp_path))
    monkeypatch.setattr("app.api.assets.get_embedding_provider", lambda: FakeEmbeddingProvider())
    monkeypatch.setattr(
        "app.services.index_jobs.get_embedding_provider", lambda: FakeEmbeddingProvider()
    )
    url = "/api/v1/datasets"

    with TestClient(create_app()) as client:
        created = client.post(url, json={"project": "semantic", "name": "traffic"})
        assert created.status_code == 201, created.text
        dataset_id = created.json()["id"]
        path = url + "/" + dataset_id

        red = client.post(
            path + "/images",
            files={"file": ("red.png", picture("red")["file"][1], "image/png")},
            data={"scene": "vehicle", "tags": '["car"]', "caption": "red car"},
        )
        blue = client.post(
            path + "/images",
            files={"file": ("blue.png", picture("blue")["file"][1], "image/png")},
            data={"scene": "pedestrian", "tags": '["person"]', "caption": "blue pedestrian"},
        )
        assert red.status_code == 200 and blue.status_code == 200

        status = client.get(path + "/semantic-index")
        assert status.status_code == 200
        assert status.json()["enabled"] is True
        assert status.json()["indexed_count"] == 0

        rebuilt = client.post(path + "/semantic-index/rebuild")
        assert rebuilt.status_code == 202, rebuilt.text
        job_id = rebuilt.json()["job_id"]
        assert rebuilt.json()["total_count"] == 2
        assert process_one_job() is True
        assert process_one_job() is True
        job = client.get(path + "/semantic-index/jobs/" + job_id)
        assert job.status_code == 200
        assert job.json()["status"] == "completed"
        assert job.json()["processed_count"] == 2

        queued = client.post(path + "/semantic-index/rebuild")
        assert queued.status_code == 202
        queued_id = queued.json()["job_id"]
        cancelled = client.post(
            path + "/semantic-index/jobs/" + queued_id + "/cancel"
        )
        assert cancelled.status_code == 200
        assert cancelled.json()["status"] == "cancelled"

        text_query = client.post(
            path + "/search", data={"mode": "semantic", "q": "find a car"}
        )
        assert text_query.status_code == 200, text_query.text
        assert text_query.json()[0]["caption"] == "red car"
        assert text_query.json()[0]["retrieval_mode"] == "semantic"

        image_query = client.post(
            path + "/search",
            files={"file": ("query.png", picture("red")["file"][1], "image/png")},
            data={"mode": "semantic"},
        )
        assert image_query.status_code == 200, image_query.text
        assert image_query.json()[0]["caption"] == "red car"

        filtered = client.post(
            path + "/search",
            data={"mode": "semantic", "q": "find a car", "scene": "pedestrian"},
        )
        assert filtered.status_code == 200, filtered.text
        assert filtered.json()[0]["caption"] == "blue pedestrian"

        changed = client.patch(
            path + "/images/" + red.json()["id"],
            json={"caption": "red car updated"},
        )
        assert changed.status_code == 200, changed.text
        stale = client.get(path + "/semantic-index")
        assert stale.json()["needs_rebuild"] is True
        blocked = client.post(
            path + "/search", data={"mode": "semantic", "q": "find a car"}
        )
        assert blocked.status_code == 409

        rebuilt_again = client.post(path + "/semantic-index/rebuild")
        assert rebuilt_again.status_code == 202, rebuilt_again.text
        assert process_one_job() is True
        assert process_one_job() is True
        refreshed = client.post(
            path + "/search", data={"mode": "semantic", "q": "find a car"}
        )
        assert refreshed.status_code == 200
        assert refreshed.json()[0]["caption"] == "red car updated"


def test_keyword_and_hybrid_search_with_fts_and_rrf(tmp_path, monkeypatch):
    class FakeEmbeddingProvider:
        model = "fake-multimodal"
        dimension = 3

        def embed_images(self, items):
            return [[1.0, 0.0, 0.0] for _ in items]

        def embed_text(self, text):
            return [1.0, 0.0, 0.0] if "car" in text.lower() else [0.0, 1.0, 0.0]

    from app.services.index_jobs import process_one_job

    monkeypatch.setattr(get_settings(), "asset_root", str(tmp_path))
    monkeypatch.setattr(
        "app.api.assets.get_embedding_provider", lambda: FakeEmbeddingProvider()
    )
    monkeypatch.setattr(
        "app.services.index_jobs.get_embedding_provider", lambda: FakeEmbeddingProvider()
    )
    url = "/api/v1/datasets"

    with TestClient(create_app()) as client:
        created = client.post(url, json={"project": "hybrid", "name": "traffic"})
        assert created.status_code == 201, created.text
        dataset_id = created.json()["id"]
        path = url + "/" + dataset_id

        red = client.post(
            path + "/images",
            files={"file": ("red-car.png", picture("red")["file"][1], "image/png")},
            data={"scene": "vehicle", "tags": '["car"]', "caption": "red car on road"},
        )
        blue = client.post(
            path + "/images",
            files={"file": ("blue-person.png", picture("blue")["file"][1], "image/png")},
            data={"scene": "pedestrian", "tags": '["person"]', "caption": "person crossing road"},
        )
        assert red.status_code == 200 and blue.status_code == 200

        fts = client.post(path + "/fts-index/rebuild")
        assert fts.status_code == 200, fts.text
        assert fts.json()["ready"] is True
        fts_status = client.get(path + "/fts-index")
        assert fts_status.status_code == 200
        assert fts_status.json()["ready"] is True

        keyword = client.post(
            path + "/search", data={"mode": "keyword", "q": "red car"}
        )
        assert keyword.status_code == 200, keyword.text
        assert keyword.json()
        assert keyword.json()[0]["caption"] == "red car on road"
        assert keyword.json()[0]["retrieval_mode"] == "full_text"
        assert "full_text_score" in keyword.json()[0]

        submitted = client.post(path + "/semantic-index/rebuild")
        assert submitted.status_code == 202, submitted.text
        assert process_one_job() is True
        assert process_one_job() is True

        hybrid = client.post(
            path + "/search", data={"mode": "hybrid", "q": "red car"}
        )
        assert hybrid.status_code == 200, hybrid.text
        assert hybrid.json()
        assert hybrid.json()[0]["id"] == red.json()["id"]
        assert "fusion_score" in hybrid.json()[0]
        assert "source_ranks" in hybrid.json()[0]
        assert "retrieval_sources" in hybrid.json()[0]
        assert set(hybrid.json()[0]["retrieval_sources"]) == {"vector", "full_text"}
        assert "semantic_score" in hybrid.json()[0]
        assert "full_text_score" in hybrid.json()[0]

        client.post(
            path + "/images",
            files={"file": ("green.png", picture("green")["file"][1], "image/png")},
            data={"scene": "vehicle", "caption": "green vehicle"},
        )
        stale = client.post(
            path + "/search", data={"mode": "keyword", "q": "vehicle"}
        )
        assert stale.status_code == 409


def test_keyword_search_can_apply_multimodal_reranker(tmp_path, monkeypatch):
    class FakeReranker:
        model = "fake-reranker"
        max_candidates = 20
        instruction = "Find relevant images."

        def __init__(self):
            self.query = None
            self.documents = None

        def score(self, query, documents):
            self.query = query
            self.documents = documents
            return [
                0.99 if "person" in document["text"].lower() else 0.1
                for document in documents
            ]

    reranker = FakeReranker()
    monkeypatch.setattr(get_settings(), "asset_root", str(tmp_path))
    monkeypatch.setattr(
        "app.api.assets.get_reranker_provider", lambda: reranker
    )
    url = "/api/v1/datasets"

    with TestClient(create_app()) as client:
        created = client.post(url, json={"project": "rerank", "name": "traffic"})
        assert created.status_code == 201, created.text
        dataset_id = created.json()["id"]
        path = url + "/" + dataset_id

        car = client.post(
            path + "/images",
            files={"file": ("car.png", picture("red")["file"][1], "image/png")},
            data={"scene": "vehicle", "caption": "road car"},
        )
        person = client.post(
            path + "/images",
            files={"file": ("person.png", picture("blue")["file"][1], "image/png")},
            data={"scene": "pedestrian", "caption": "road person"},
        )
        assert car.status_code == 200 and person.status_code == 200
        assert client.post(path + "/fts-index/rebuild").status_code == 200

        status = client.get(path + "/reranker")
        assert status.status_code == 200
        assert status.json()["configured"] is True
        assert status.json()["model"] == "fake-reranker"

        response = client.post(
            path + "/search",
            data={"mode": "keyword", "q": "road", "rerank": "true"},
        )
        assert response.status_code == 200, response.text
        assert response.json()[0]["id"] == person.json()["id"]
        assert response.json()[0]["rerank_applied"] is True
        assert response.json()[0]["rerank_score"] == 0.99
        assert response.json()[0]["rerank_rank"] == 1
        assert reranker.query == {"text": "road"}
        assert len(reranker.documents) == 2
        assert all("image" in document for document in reranker.documents)

        disabled = client.post(
            path + "/search",
            data={"mode": "keyword", "q": "road"},
        )
        assert disabled.status_code == 200
        assert "rerank_applied" not in disabled.json()[0]
