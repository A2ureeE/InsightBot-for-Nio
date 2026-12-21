#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"

export DC_ROOT="${DC_ROOT:-$(cd .. && pwd)}"
export DC_ADMIN_TOKEN="${DC_ADMIN_TOKEN:?请先设置 DC_ADMIN_TOKEN}"
export DC_ALLOWED_HOSTS="${DC_ALLOWED_HOSTS:-localhost,127.0.0.1}"
export DC_DB_PATH="${DC_DB_PATH:-$PWD/data/dc_insight.db}"

exec python3 -m uvicorn app.main:app \
  --host "${DC_HOST:-0.0.0.0}" \
  --port "${DC_PORT:-8000}" \
  --workers 1
