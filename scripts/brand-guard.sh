#!/bin/sh
# Fails if a forbidden term appears in tracked files (or in a commit message file passed as $1).
# The term itself is never committed: it comes from $BRAND_GUARD_PATTERN (CI secret) or from the
# gitignored file .brand-guard.local (one extended regex, case-insensitive).
set -eu

pattern="${BRAND_GUARD_PATTERN:-}"
if [ -z "$pattern" ] && [ -f .brand-guard.local ]; then
  pattern="$(tr -d '\n' < .brand-guard.local)"
fi

if [ -z "$pattern" ]; then
  if [ "${CI:-}" = "true" ] && [ "${BRAND_GUARD_OPTIONAL:-}" != "true" ]; then
    echo "brand-guard: BRAND_GUARD_PATTERN is not set" >&2
    exit 1
  fi
  echo "brand-guard: no pattern configured, skipping (create .brand-guard.local)" >&2
  exit 0
fi

if [ "$#" -gt 0 ]; then
  # Commit message mode
  if grep -i -q -E "$pattern" "$1"; then
    echo "brand-guard: the commit message contains a forbidden term" >&2
    exit 1
  fi
  exit 0
fi

# File names (git grep only reads contents)
if git ls-files --cached | grep -i -E "$pattern"; then
  echo "brand-guard: the file names above contain a forbidden term" >&2
  exit 1
fi

# Tracked + staged files (index), never the ignored local material.
# git grep exits 0 on a match, 1 on no match, >1 on error (an error must fail too)
status=0
git grep --cached -I -i -l -E "$pattern" -- . ':!**/package-lock.json' || status=$?
if [ "$status" -eq 0 ]; then
  echo "brand-guard: the files above contain a forbidden term" >&2
  exit 1
fi
if [ "$status" -gt 1 ]; then
  echo "brand-guard: git grep failed" >&2
  exit "$status"
fi
