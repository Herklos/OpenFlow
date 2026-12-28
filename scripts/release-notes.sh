#!/bin/bash
# Prints the section of CHANGELOG.md for a version, without its heading.
set -euo pipefail
version=${1:?usage: release-notes.sh VERSION}
awk -v version="$version" '
  /^## / { on = ($2 == version); if (on) found = 1; next }
  on { print }
  END { exit !found }
' "$(dirname "$0")/../CHANGELOG.md" || { echo "release-notes: no section for $version in CHANGELOG.md" >&2; exit 1; }
