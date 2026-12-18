import json

import pytest

from app.services.embeddings import (
    DashScopeMultimodalEmbeddingProvider,
    EmbeddingProviderError,
)


class FakeResponse:
    def __init__(self, payload):
        self.payload = json.dumps(payload).encode()

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return False

    def read(self):
        return self.payload


def test_dashscope_provider_normalizes_and_parses_vectors(monkeypatch):
    captured = {}

    def fake_urlopen(request, timeout):
        captured["timeout"] = timeout
        captured["headers"] = request.headers
        captured["payload"] = json.loads(request.data.decode())
        return FakeResponse({
            "output": {
                "embeddings": [
                    {"index": 0, "type": "text", "embedding": [3.0, 4.0]},
                ]
            }
        })

    monkeypatch.setattr("app.services.embeddings.urlopen", fake_urlopen)
    provider = DashScopeMultimodalEmbeddingProvider(
        api_key="test-key",
        endpoint="https://embedding.example/v1",
        model="test-model",
        dimension=2,
        timeout=12,
    )

    vector = provider.embed_text("a red car")

    assert vector == pytest.approx([0.6, 0.8])
    assert captured["timeout"] == 12
    assert captured["headers"]["Authorization"] == "Bearer test-key"
    assert captured["payload"]["model"] == "test-model"
    assert captured["payload"]["input"]["contents"] == [{"text": "a red car"}]


def test_dashscope_provider_rejects_wrong_vector_dimension(monkeypatch):
    monkeypatch.setattr(
        "app.services.embeddings.urlopen",
        lambda *_args, **_kwargs: FakeResponse({
            "output": {"embeddings": [{"index": 0, "embedding": [1.0]}]}
        }),
    )
    provider = DashScopeMultimodalEmbeddingProvider(
        api_key="test-key",
        endpoint="https://embedding.example/v1",
        model="test-model",
        dimension=2,
    )

    with pytest.raises(EmbeddingProviderError, match="dimension"):
        provider.embed_text("query")


def test_dashscope_provider_rejects_empty_text():
    provider = DashScopeMultimodalEmbeddingProvider(
        api_key="test-key",
        endpoint="https://embedding.example/v1",
        model="test-model",
        dimension=2,
    )

    with pytest.raises(ValueError, match="empty"):
        provider.embed_text("  ")
