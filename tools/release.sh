#!/usr/bin/env bash
# tools/release.sh — cut a release from a clean working tree.
#
#   tools/release.sh 1.1.0            # bump package.json, build, tag, push
#   tools/release.sh 1.1.0 --local    # same, but stop after the local build
#
# The tag push is what triggers .github/workflows/release.yml, which builds the
# signed widget again and attaches it to the GitHub release.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

VERSION="${1:-}"
LOCAL=0
[ "${2:-}" = "--local" ] && LOCAL=1

if [ -z "$VERSION" ]; then
  echo "usage: tools/release.sh <version> [--local]" >&2
  exit 1
fi
if [ -n "$(git status --porcelain)" ]; then
  echo "working tree is not clean" >&2
  exit 1
fi
# the notes are a summary written for the version - what changed, what is fixed -
# not the commit bodies; the release workflow publishes this file
NOTES="docs/release-notes/v$VERSION.md"
if [ ! -f "$NOTES" ]; then
  echo "missing the release notes: $NOTES (what changed / what is fixed / what was removed)" >&2
  exit 1
fi

npm version "$VERSION" --no-git-tag-version >/dev/null
node tools/check-bundles.js
node tools/build.js
(cd dist && sha256sum ./*.wgt > SHA256SUMS.txt && cat SHA256SUMS.txt)

if [ "$LOCAL" = "1" ]; then
  echo "local build only; package.json bumped to $VERSION (not committed)"
  exit 0
fi

git add package.json
git commit -m "release: v$VERSION"
git tag -a "v$VERSION" -m "v$VERSION"
git push && git push --tags
echo "tag v$VERSION pushed — the Release workflow is building the asset"
