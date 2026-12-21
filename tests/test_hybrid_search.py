from app.services.hybrid_search import reciprocal_rank_fusion


def test_rrf_fuses_ranked_lists_and_keeps_source_ranks():
    vector = [
        {"id": "a", "caption": "semantic first", "semantic_score": 0.9},
        {"id": "b", "caption": "semantic second", "semantic_score": 0.8},
    ]
    lexical = [
        {"id": "b", "caption": "keyword first", "full_text_score": 0.95},
        {"id": "c", "caption": "keyword second", "full_text_score": 0.7},
    ]

    fused = reciprocal_rank_fusion({"vector": vector, "full_text": lexical})

    assert [item["id"] for item in fused] == ["b", "a", "c"]
    assert fused[0]["retrieval_sources"] == ["vector", "full_text"]
    assert fused[0]["source_ranks"] == {"vector": 2, "full_text": 1}
    assert fused[0]["retrieval_mode"] == "hybrid"
    assert fused[0]["semantic_score"] == 0.8
    assert fused[0]["full_text_score"] == 0.95
    assert fused[1]["retrieval_mode"] == "vector"
    assert fused[2]["retrieval_mode"] == "full_text"


def test_rrf_deduplicates_ids_and_applies_channel_weights():
    fused = reciprocal_rank_fusion(
        {
            "vector": [{"id": "same"}, {"id": "same"}, {"id": "vector-only"}],
            "full_text": [{"id": "lexical-only"}],
        },
        weights={"vector": 0.5, "full_text": 1.0},
    )

    assert len(fused) == 3
    same = next(item for item in fused if item["id"] == "same")
    assert same["source_ranks"] == {"vector": 1}
    assert same["fusion_score"] == round(0.5 / 61, 8)
