"""Deterministic reciprocal-rank fusion helpers for hybrid retrieval."""
from __future__ import annotations

from collections import defaultdict
from collections.abc import Mapping, Sequence
from typing import Any

DEFAULT_RRF_K = 60


def reciprocal_rank_fusion(
    ranked_lists: Mapping[str, Sequence[dict[str, Any]]],
    *,
    k: int = DEFAULT_RRF_K,
    weights: Mapping[str, float] | None = None,
) -> list[dict[str, Any]]:
    """Fuse ranked candidate lists by stable ID, preserving per-channel ranks."""
    if k < 1:
        raise ValueError("RRF k must be greater than zero")

    scores: dict[str, float] = defaultdict(float)
    ranks: dict[str, dict[str, int]] = defaultdict(dict)
    documents: dict[str, dict[str, Any]] = {}

    for channel, rows in ranked_lists.items():
        weight = (weights or {}).get(channel, 1.0)
        if weight <= 0:
            continue
        seen: set[str] = set()
        for rank, row in enumerate(rows, start=1):
            item_id = str(row.get("id") or "")
            if not item_id or item_id in seen:
                continue
            seen.add(item_id)
            scores[item_id] += weight / (k + rank)
            ranks[item_id][channel] = rank
            if item_id not in documents:
                documents[item_id] = dict(row)

    fused = []
    for item_id, score in scores.items():
        fused.append(
            documents[item_id]
            | {
                "fusion_score": round(score, 8),
                "retrieval_sources": list(ranks[item_id]),
                "source_ranks": ranks[item_id],
                "retrieval_mode": (
                    "hybrid" if len(ranks[item_id]) > 1 else next(iter(ranks[item_id]))
                ),
            }
        )
    return sorted(fused, key=lambda item: (-item["fusion_score"], item["id"]))
