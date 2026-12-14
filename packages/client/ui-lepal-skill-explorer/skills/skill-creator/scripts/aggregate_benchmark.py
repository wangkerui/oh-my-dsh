#!/usr/bin/env python3
"""Aggregate skill evaluation runs into benchmark.json and benchmark.md.

Adapted from Anthropic's skills/skill-creator (Apache-2.0). See ../NOTICE.
The input is the grading.json layout produced by the evaluation workflow:
<benchmark>/eval-*/<configuration>/run-*/grading.json.
"""

from __future__ import annotations

import argparse
import json
import math
import sys
from datetime import datetime, timezone
from pathlib import Path


def stats(values: list[float]) -> dict[str, float]:
    """Return rounded mean, sample standard deviation, minimum and maximum."""
    if not values:
        return {"mean": 0.0, "stddev": 0.0, "min": 0.0, "max": 0.0}
    mean = sum(values) / len(values)
    variance = sum((value - mean) ** 2 for value in values) / (len(values) - 1) if len(values) > 1 else 0.0
    return {
        "mean": round(mean, 4),
        "stddev": round(math.sqrt(variance), 4),
        "min": round(min(values), 4),
        "max": round(max(values), 4),
    }


def load_runs(root: Path) -> dict[str, list[dict]]:
    """Load grading.json files grouped by configuration name."""
    search = root / "runs" if (root / "runs").is_dir() else root
    evals = sorted(search.glob("eval-*"))
    if not evals:
        raise ValueError(f"No eval-* directories under {root}")
    results: dict[str, list[dict]] = {}
    for eval_dir in evals:
        for config_dir in sorted(eval_dir.iterdir()):
            run_dirs = sorted(config_dir.glob("run-*")) if config_dir.is_dir() else []
            if not run_dirs:
                continue
            for run_dir in run_dirs:
                grading_path = run_dir / "grading.json"
                if not grading_path.is_file():
                    print(f"Warning: missing {grading_path}", file=sys.stderr)
                    continue
                grading = json.loads(grading_path.read_text(encoding="utf-8"))
                summary = grading.get("summary", {})
                timing = grading.get("timing", {})
                results.setdefault(config_dir.name, []).append({
                    "eval": eval_dir.name,
                    "run": run_dir.name,
                    "pass_rate": float(summary.get("pass_rate", 0.0)),
                    "passed": int(summary.get("passed", 0)),
                    "failed": int(summary.get("failed", 0)),
                    "total": int(summary.get("total", 0)),
                    "time_seconds": float(timing.get("total_duration_seconds", 0.0)),
                    "tokens": int(timing.get("total_tokens", 0)),
                    "expectations": grading.get("expectations", []),
                })
    if not results:
        raise ValueError(f"No completed runs under {root}")
    return results


def build(root: Path, skill_name: str) -> dict:
    """Build benchmark data from a results directory."""
    runs = load_runs(root)
    summary = {}
    for config, entries in runs.items():
        summary[config] = {
            "pass_rate": stats([entry["pass_rate"] for entry in entries]),
            "time_seconds": stats([entry["time_seconds"] for entry in entries]),
            "tokens": stats([float(entry["tokens"]) for entry in entries]),
        }
    return {
        "metadata": {
            "skill_name": skill_name or "<skill-name>",
            "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "configurations": list(runs),
        },
        "summary": summary,
        "runs": [entry | {"configuration": config} for config, entries in runs.items() for entry in entries],
    }


def markdown(data: dict) -> str:
    """Render a compact human-readable benchmark."""
    configs = data["metadata"]["configurations"]
    lines = [f"# Skill Benchmark: {data['metadata']['skill_name']}", "", "| Configuration | Pass rate | Time (s) | Tokens |", "|---|---:|---:|---:|"]
    for config in configs:
        item = data["summary"][config]
        lines.append(
            f"| {config} | {item['pass_rate']['mean'] * 100:.1f}% | "
            f"{item['time_seconds']['mean']:.1f} | {item['tokens']['mean']:.0f} |"
        )
    return "\n".join(lines) + "\n"


def main() -> int:
    parser = argparse.ArgumentParser(description="Aggregate skill evaluation runs")
    parser.add_argument("benchmark_dir", type=Path)
    parser.add_argument("--skill-name", default="")
    parser.add_argument("--output", "-o", type=Path)
    args = parser.parse_args()
    try:
        data = build(args.benchmark_dir, args.skill_name)
    except (OSError, ValueError, json.JSONDecodeError) as error:
        print(f"Error: {error}", file=sys.stderr)
        return 1
    output = args.output or args.benchmark_dir / "benchmark.json"
    output.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
    output.with_suffix(".md").write_text(markdown(data), encoding="utf-8")
    print(f"Generated: {output}")
    print(f"Generated: {output.with_suffix('.md')}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
