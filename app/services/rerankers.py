"""Provider-neutral multimodal reranking adapter.

The HTTP adapter uses a small, explicit gateway contract. A model-serving gateway
can implement this contract around Qwen3-VL-Reranker or another cross-encoder.
"""
from __future__ import annotations

import json
import math
from typing import Protocol
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from app.core.config import get_settings


class RerankerProviderError(RuntimeError):
    """Raised when a reranker cannot return a valid score for every candidate."""


class RerankerProvider(Protocol):
    model: str
    max_candidates: int
    instruction: str

    def score(
        self, query: dict[str, str], documents: list[dict[str, str]]
    ) -> list[float]: ...


class HttpJsonRerankerProvider:
    """HTTP adapter for a model gateway exposing the documented rerank contract."""

    def __init__(
        self,
        endpoint: str,
        model: str,
        max_candidates: int,
        instruction: str,
        timeout: float = 60.0,
        api_key: str = "",
    ):
        self.endpoint = endpoint
        self.model = model
        self.max_candidates = max_candidates
        self.instruction = instruction
        self.timeout = timeout
        self.api_key = api_key

    def score(
        self, query: dict[str, str], documents: list[dict[str, str]]
    ) -> list[float]:
        if not documents:
            return []
        payload = {
            "model": self.model,
            "instruction": self.instruction,
            "query": query,
            "documents": documents,
        }
        request = Request(
            self.endpoint,
            data=json.dumps(payload).encode("utf-8"),
            headers={
                "Content-Type": "application/json",
                **({"Authorization": "Bearer " + self.api_key} if self.api_key else {}),
            },
            method="POST",
        )
        try:
            with urlopen(request, timeout=self.timeout) as response:
                result = json.loads(response.read().decode("utf-8"))
        except HTTPError as exc:
            detail = exc.read().decode("utf-8", errors="replace")[:1000]
            raise RerankerProviderError(
                f"Reranker returned HTTP {exc.code}: {detail}"
            ) from exc
        except (URLError, TimeoutError, OSError) as exc:
            raise RerankerProviderError(f"Reranker request failed: {exc}") from exc
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise RerankerProviderError("Reranker returned invalid JSON") from exc

        scores = result.get("scores")
        if scores is None and isinstance(result.get("data"), dict):
            scores = result["data"].get("scores")
        if not isinstance(scores, list) or len(scores) != len(documents):
            raise RerankerProviderError(
                "Reranker must return one score for each input document"
            )
        try:
            values = [float(value) for value in scores]
        except (TypeError, ValueError) as exc:
            raise RerankerProviderError("Reranker returned a non-numeric score") from exc
        if not all(math.isfinite(value) for value in values):
            raise RerankerProviderError("Reranker returned a non-finite score")
        return values


def get_reranker_provider() -> RerankerProvider | None:
    settings = get_settings()
    if not settings.reranker_enabled:
        return None
    if settings.reranker_provider != "http_json":
        raise RerankerProviderError(
            f"Unsupported reranker provider: {settings.reranker_provider}"
        )
    if not settings.reranker_endpoint.strip():
        raise RerankerProviderError(
            "RERANKER_ENDPOINT must be configured when reranking is enabled"
        )
    if not 1 <= settings.reranker_max_candidates <= 100:
        raise RerankerProviderError("RERANKER_MAX_CANDIDATES must be between 1 and 100")
    return HttpJsonRerankerProvider(
        endpoint=settings.reranker_endpoint,
        model=settings.reranker_model,
        max_candidates=settings.reranker_max_candidates,
        instruction=settings.reranker_instruction,
        timeout=settings.reranker_timeout,
        api_key=settings.reranker_api_key,
    )
