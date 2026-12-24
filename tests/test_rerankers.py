from __future__ import annotations

import json
from unittest.mock import patch

import pytest

from app.services.rerankers import (
    HttpJsonRerankerProvider,
    RerankerProviderError,
    get_reranker_provider,
)


def test_http_json_reranker_sends_multimodal_payload_and_returns_scores():
    captured = {}

    class FakeResponse:
        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return False

        def read(self):
            return json.dumps({"scores": [0.25, 0.9]}).encode()

    def fake_urlopen(request, timeout):
        captured["payload"] = json.loads(request.data)
        captured["timeout"] = timeout
        captured["authorization"] = request.get_header("Authorization")
        return FakeResponse()

    provider = HttpJsonRerankerProvider(
        endpoint="http://model-gateway/rerank",
        model="Qwen/Qwen3-VL-Reranker-2B",
        max_candidates=20,
        instruction="Find relevant images.",
        timeout=12,
        api_key="test-secret",
    )
    with patch("app.services.rerankers.urlopen", fake_urlopen):
        scores = provider.score(
            {"text": "night road pedestrian"},
            [{"text": "person on road", "image": "data:image/jpeg;base64,AA=="}, {"text": "car"}],
        )

    assert scores == [0.25, 0.9]
    assert captured["payload"]["model"] == "Qwen/Qwen3-VL-Reranker-2B"
    assert captured["payload"]["query"]["text"] == "night road pedestrian"
    assert captured["payload"]["documents"][0]["image"].startswith("data:image/jpeg")
    assert captured["timeout"] == 12
    assert captured["authorization"] == "Bearer test-secret"


@pytest.mark.parametrize(
    "response",
    [
        {"scores": [0.5]},
        {"scores": ["not-a-number", 0.1]},
        {"scores": [float("nan"), 0.1]},
    ],
)
def test_http_json_reranker_rejects_invalid_scores(response):
    class FakeResponse:
        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return False

        def read(self):
            return json.dumps(response).encode()

    provider = HttpJsonRerankerProvider(
        endpoint="http://model-gateway/rerank",
        model="test",
        max_candidates=10,
        instruction="test",
    )
    with patch("app.services.rerankers.urlopen", lambda *_args, **_kwargs: FakeResponse()):
        with pytest.raises(RerankerProviderError):
            provider.score({"text": "query"}, [{"text": "a"}, {"text": "b"}])


def test_get_reranker_provider_requires_endpoint_when_enabled(monkeypatch):
    from app.core.config import get_settings

    settings = get_settings()
    monkeypatch.setattr(settings, "reranker_enabled", True)
    monkeypatch.setattr(settings, "reranker_endpoint", "")
    with pytest.raises(RerankerProviderError, match="RERANKER_ENDPOINT"):
        get_reranker_provider()
