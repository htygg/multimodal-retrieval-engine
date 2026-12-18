from io import BytesIO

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
        assert len(c.post(path + "/search?offset=1").json()) == 1
