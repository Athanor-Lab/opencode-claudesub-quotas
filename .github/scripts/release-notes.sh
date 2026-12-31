#!/bin/sh
# Prints what CHANGELOG.md says about a version, without its title. Fails when it says nothing.
set -eu
notes="$(awk -v version="$1" '
  /^## / { found = ($2 == version); next }
  found { print }
' "$(dirname "$0")/../../CHANGELOG.md" | sed -e '/./,$!d')"
[ -n "$notes" ] || { echo "CHANGELOG.md has no section for $1" >&2; exit 1; }
printf '%s\n' "$notes"
