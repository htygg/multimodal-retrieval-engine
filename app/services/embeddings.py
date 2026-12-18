"""Provider-neutral multimodal embedding integration.

The first concrete provider uses the DashScope multimodal embedding REST API.
No model weights or GPU runtime are installed in the FastAPI application.
"""
from __future__ import annotations

import base64
import json
import math
from typing import Protocol
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from app.core.config import get_settings


class EmbeddingProviderError(RuntimeError):
    """Raised when a configured embedding provider cannot return a valid vector."""


class EmbeddingProvider(Protocol):
    model: str
    dimension: int

    def embed_text(self, text: str) -> list[float]: ...

    def embed_images(self, images: list[tuple[bytes, str]]) -> list[list[float]]: ...


class DashScopeMultimodalEmbeddingProvider:
    """DashScope/QwenCloud independent multimodal embedding adapter."""

    def __init__(
        self,
        api_key: str,
        endpoint: str,
        model: str,
        dimension: int,
        timeout: float = 45.0,
    ):
        self.api_key = api_key
        self.endpoint = endpoint
        self.model = model
        self.dimension = dimension
        self.timeout = timeout

    def _request(self, contents: list[dict[str, str]]) -> list[list[float]]:
        payload = {
            "model": self.model,
            "input": {"contents": contents},
            "parameters": {"dimension": self.dimension},
        }
        request = Request(
            self.endpoint,
            data=json.dumps(payload).encode("utf-8"),
            headers={
                "Authorization": "Bearer " + self.api_key,
                "Content-Type": "application/json",
            },
            method="POST",
        )
        try:
            with urlopen(request, timeout=self.timeout) as response:
                result = json.loads(response.read().decode("utf-8"))
        except HTTPError as exc:
            detail = exc.read().decode("utf-8", errors="replace")[:1000]
            raise EmbeddingProviderError(
                f"Embedding provider returned HTTP {exc.code}: {detail}"
            ) from exc
        except (URLError, TimeoutError, OSError) as exc:
            raise EmbeddingProviderError(f"Embedding provider request failed: {exc}") from exc
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise EmbeddingProviderError("Embedding provider returned invalid JSON") from exc

        if result.get("code"):
            raise EmbeddingProviderError(
                str(result.get("message") or result.get("code"))[:1000]
            )
        rows = result.get("output", {}).get("embeddings")
        if not isinstance(rows, list) or len(rows) != len(contents):
            raise EmbeddingProviderError("Embedding provider returned an unexpected result count")

        vectors: list[list[float]] = []
        for row in sorted(rows, key=lambda item: item.get("index", 0)):
            raw_vector = row.get("embedding")
            if not isinstance(raw_vector, list) or len(raw_vector) != self.dimension:
                raise EmbeddingProviderError(
                    f"Expected {self.dimension}-dimension embedding vector"
                )
            vector = [float(value) for value in raw_vector]
            if not all(math.isfinite(value) for value in vector):
                raise EmbeddingProviderError("Embedding vector contains non-finite values")
            norm = math.sqrt(sum(value * value for value in vector))
            if norm == 0:
                raise EmbeddingProviderError("Embedding provider returned a zero vector")
            vectors.append([value / norm for value in vector])
        return vectors

    def embed_text(self, text: str) -> list[float]:
        if not text.strip():
            raise ValueError("Text query cannot be empty")
        return self._request([{"text": text}])[0]

    def embed_images(self, images: list[tuple[bytes, str]]) -> list[list[float]]:
        contents = []
        for raw, mime_type in images:
            encoded = base64.b64encode(raw).decode("ascii")
            contents.append({"image": f"data:{mime_type};base64,{encoded}"})
        if not contents:
            return []
        return self._request(contents)


def get_embedding_provider() -> EmbeddingProvider | None:
    settings = get_settings()
    if not settings.semantic_embedding_enabled or not settings.semantic_embedding_api_key:
        return None
    if settings.semantic_embedding_provider != "dashscope":
        raise EmbeddingProviderError(
            f"Unsupported embedding provider: {settings.semantic_embedding_provider}"
        )
    return DashScopeMultimodalEmbeddingProvider(
        api_key=settings.semantic_embedding_api_key,
        endpoint=settings.semantic_embedding_endpoint,
        model=settings.semantic_embedding_model,
        dimension=settings.semantic_embedding_dimension,
        timeout=settings.semantic_embedding_timeout,
    )
