"""Run offline Recall/MRR/nDCG evaluation against a running retrieval API.

Judgment JSONL schema:
{"query_id":"q1","query":"夜间道路上的行人","relevance":{"<asset-id>":2,"<another-asset-id>":1}}
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Any

import httpx

from app.services.retrieval_metrics import evaluate_rankings


def load_judgments(path: Path) -> list[dict[str, Any]]:
    rows = []
    for line_number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
        if not line.strip():
            continue
        item = json.loads(line)
        if not item.get("query_id") or not item.get("query", "").strip():
            raise ValueError(f"Line {line_number}: query_id and query are required")
        if not isinstance(item.get("relevance"), (dict, list)):
            raise ValueError(f"Line {line_number}: relevance must be an object or list")
        rows.append(item)
    if not rows:
        raise ValueError("Judgment file is empty")
    return rows


def run_mode(
    client: httpx.Client,
    base_url: str,
    dataset_id: str,
    judgments: list[dict[str, Any]],
    mode: str,
    k: int,
    rerank: bool = False,
) -> dict[str, Any]:
    rankings: dict[str, list[str]] = {}
    relevance: dict[str, dict[str, int] | list[str]] = {}
    for item in judgments:
        response = client.post(
            f"{base_url.rstrip('/')}/api/v1/datasets/{dataset_id}/search",
            data={"mode": mode, "q": item["query"], "rerank": str(rerank).lower()},
            params={"limit": k},
        )
        response.raise_for_status()
        rankings[item["query_id"]] = [
            str(row["id"]) for row in response.json() if row.get("id")
        ]
        relevance[item["query_id"]] = item["relevance"]
    return evaluate_rankings(rankings, relevance, ks=tuple(sorted({1, 5, k})))


def main() -> None:
    parser = argparse.ArgumentParser(description="Evaluate retrieval modes on a labeled query set")
    parser.add_argument("--base-url", default="http://127.0.0.1:8000")
    parser.add_argument("--dataset-id", required=True)
    parser.add_argument("--judgments", type=Path, required=True)
    parser.add_argument("--modes", default="keyword,semantic,hybrid")
    parser.add_argument("--k", type=int, default=10)
    parser.add_argument(
        "--rerank", action="store_true", help="Enable reranking for each selected mode"
    )
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    if args.k < 1:
        parser.error("--k must be greater than zero")

    judgments = load_judgments(args.judgments)
    report = {
        "dataset_id": args.dataset_id,
        "query_count": len(judgments),
        "cutoff": args.k,
        "rerank": args.rerank,
        "results": {},
    }
    with httpx.Client(timeout=120) as client:
        for mode in [value.strip() for value in args.modes.split(",") if value.strip()]:
            report["results"][mode] = run_mode(
                client, args.base_url, args.dataset_id, judgments, mode, args.k, args.rerank
            )

    rendered = json.dumps(report, ensure_ascii=False, indent=2)
    if args.output:
        args.output.write_text(rendered + "\n", encoding="utf-8")
    print(rendered)


if __name__ == "__main__":
    main()
