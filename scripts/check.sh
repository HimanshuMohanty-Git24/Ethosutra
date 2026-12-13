#!/usr/bin/env bash
# Quality gates (AGENTS.md). Fails on the first failing gate; never masks an exit code.
set -euo pipefail
cd "$(dirname "$0")/.."
uv run ruff check src tests scripts infrastructure
uv run ruff format --check src tests scripts infrastructure
uv run mypy src
uv run pytest -q -p no:cacheprovider
echo "all gates passed"
