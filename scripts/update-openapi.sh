#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
REPO="${HOLYARRS_REPO:-HolyArrs/HolyArrs}"
TAG="${1:-}"
if [ -z "$TAG" ]; then
	TAG="$(curl -fsSL "https://api.github.com/repos/$REPO/releases/latest" | python3 -c 'import json, sys; print(json.load(sys.stdin)["tag_name"])')"
fi
OLD="$(tr -d '[:space:]' < holyarrs-openapi.version)"
NEW="$(mktemp)"
trap 'rm -f "$NEW"' EXIT

curl -fsSL --retry 3 -o "$NEW" "https://raw.githubusercontent.com/$REPO/$TAG/app/backend/cmd/holyarrs/openapi.json"
python3 -c 'import json, sys; json.load(open(sys.argv[1]))' "$NEW"

if [ -f target/api/endpoints.json ]; then
	python3 scripts/api-drift.py --pinned holyarrs-openapi.json --pinned-label "$OLD" --compare "$NEW" --compare-label "$TAG"
fi

cp "$NEW" holyarrs-openapi.json
echo "$TAG" > holyarrs-openapi.version
echo "holyarrs-openapi.json is now HolyArrs $TAG (was $OLD). Run scripts/check-api.sh next."
