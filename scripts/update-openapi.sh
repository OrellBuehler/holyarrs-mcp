#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="${1:-$ROOT/holyarrs-openapi.json}"
SPEC_URL="${HOLYARRS_SPEC_URL:-https://raw.githubusercontent.com/HolyArrs/HolyArrs/main/app/backend/cmd/holyarrs/openapi.json}"

curl -fsSL "$SPEC_URL" -o "$OUT"

echo "Wrote $OUT (version $(node -p "require('$OUT').info.version"))"
