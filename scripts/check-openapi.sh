#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
REPO="${HOLYARRS_REPO:-HolyArrs/HolyArrs}"
VERSION="$(tr -d '[:space:]' < holyarrs-openapi.version)"
URL="https://raw.githubusercontent.com/$REPO/$VERSION/app/backend/cmd/holyarrs/openapi.json"
UPSTREAM="$(mktemp)"
trap 'rm -f "$UPSTREAM"' EXIT

if ! curl -fsSL --retry 3 -o "$UPSTREAM" "$URL"; then
	echo "::error::Could not download the spec of HolyArrs $VERSION from $URL. Is holyarrs-openapi.version a release tag?"
	exit 1
fi

if ! cmp -s "$UPSTREAM" holyarrs-openapi.json; then
	echo "::error::holyarrs-openapi.json is not the spec of HolyArrs $VERSION. Run scripts/update-openapi.sh $VERSION instead of editing it."
	exit 1
fi
echo "holyarrs-openapi.json is the spec of HolyArrs $VERSION."
