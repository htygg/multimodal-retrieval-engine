import pytest

from app.services.retrieval_metrics import evaluate_rankings


def test_retrieval_metrics_for_ranked_results():
    result = evaluate_rankings(
        {"q1": ["b", "a", "c"], "q2": ["y", "x"]},
        {"q1": {"b": 2, "c": 1}, "q2": ["y"]},
        ks=(1, 3),
    )

    assert result["query_count"] == 2
    assert result["metrics"]["recall@1"] == 0.75
    assert result["metrics"]["recall@3"] == 1.0
    assert result["metrics"]["mrr"] == 1.0
    assert result["metrics"]["ndcg@3"] > 0.95
    assert result["per_query"]["q1"]["mrr"] == 1.0


def test_retrieval_metrics_reject_empty_or_invalid_cutoffs():
    with pytest.raises(ValueError):
        evaluate_rankings({}, {}, ks=(1, 5))
    with pytest.raises(ValueError):
        evaluate_rankings({"q": ["a"]}, {"q": ["a"]}, ks=(0,))
