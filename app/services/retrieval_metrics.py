"""Offline information-retrieval metrics for repeatable search evaluation."""
from __future__ import annotations

import math
from collections.abc import Mapping, Sequence
from typing import Any


def evaluate_rankings(
    rankings: Mapping[str, Sequence[str]],
    relevance: Mapping[str, Mapping[str, int] | Sequence[str] | set[str]],
    *,
    ks: tuple[int, ...] = (1, 5, 10),
) -> dict[str, Any]:
    """Calculate macro Recall@K, MRR and graded nDCG@K over judged queries."""
    if not ks or any(k < 1 for k in ks):
        raise ValueError("All evaluation cutoffs must be positive")
    query_ids = sorted(set(rankings) & set(relevance))
    if not query_ids:
        raise ValueError("No queries have both rankings and relevance judgments")

    per_query: dict[str, dict[str, float]] = {}
    for query_id in query_ids:
        judged = relevance[query_id]
        grades = (
            {str(doc_id): int(grade) for doc_id, grade in judged.items()}
            if isinstance(judged, Mapping)
            else {str(doc_id): 1 for doc_id in judged}
        )
        relevant_ids = {doc_id for doc_id, grade in grades.items() if grade > 0}
        ranked_ids = list(dict.fromkeys(str(item) for item in rankings[query_id]))
        metrics: dict[str, float] = {}
        first_relevant = next(
            (rank for rank, doc_id in enumerate(ranked_ids, start=1) if doc_id in relevant_ids),
            None,
        )
        metrics["mrr"] = 1.0 / first_relevant if first_relevant else 0.0

        for k in ks:
            retrieved = ranked_ids[:k]
            metrics[f"recall@{k}"] = (
                len(set(retrieved) & relevant_ids) / len(relevant_ids)
                if relevant_ids else 0.0
            )
            dcg = sum(
                (2 ** grades.get(doc_id, 0) - 1) / math.log2(rank + 1)
                for rank, doc_id in enumerate(retrieved, start=1)
            )
            ideal = sorted(grades.values(), reverse=True)[:k]
            idcg = sum(
                (2**grade - 1) / math.log2(rank + 1)
                for rank, grade in enumerate(ideal, start=1)
            )
            metrics[f"ndcg@{k}"] = dcg / idcg if idcg else 0.0
        per_query[query_id] = metrics

    metric_names = next(iter(per_query.values()))
    aggregate = {
        name: round(sum(values[name] for values in per_query.values()) / len(per_query), 6)
        for name in metric_names
    }
    return {
        "query_count": len(query_ids),
        "metrics": aggregate,
        "per_query": per_query,
    }
