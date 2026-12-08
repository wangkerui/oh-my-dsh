# Skill evaluation files

The optional helpers use a small, JSON-only layout. They do not call a model or a network service.

## Directory layout

```text
benchmark/
├── eval-1/
│   ├── with_skill/
│   │   └── run-1/
│   │       └── grading.json
│   └── without_skill/
│       └── run-1/
│           └── grading.json
└── benchmark.json        written by aggregate_benchmark.py
```

Each `run-*` directory contains one `grading.json`:

```json
{
  "summary": {
    "pass_rate": 0.75,
    "passed": 3,
    "failed": 1,
    "total": 4
  },
  "timing": {
    "total_duration_seconds": 12.4,
    "total_tokens": 840
  },
  "expectations": [
    {
      "text": "The output contains the requested heading",
      "passed": true,
      "evidence": "Observed in final.md"
    }
  ]
}
```

`pass_rate` is optional when `passed` and `total` are supplied; the aggregator prefers the explicit rate. `timing` is optional and defaults to zero.

## Commands

Package a skill:

```sh
python scripts/package_skill.py <skill-directory>
```

Aggregate completed runs:

```sh
python scripts/aggregate_benchmark.py <benchmark-directory> --skill-name <name>
```

Both scripts use only the Python standard library. If Python is unavailable, create the zip manually and review the outputs without a numeric benchmark.
