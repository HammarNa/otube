#!/usr/bin/env bash
# tools/install.sh — install a built .wgt on a Tizen TV over the developer
# (sdb) channel and launch it.
#
#   TV_IP=<tv> tools/install.sh [path/to/otube-<version>.wgt]
#
# The TV must be in developer mode with this computer's IP allowed.
# Uses the `sdb` CLI when it is on the PATH; otherwise a Python sdb client
# ($TVCTL/sdb.py + sdbrun.py: same protocol, no Tizen Studio needed).
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TV="${TV_IP:?set TV_IP to the TV address}"
VERSION="$(node -p "require('$ROOT/package.json').version")"
WGT="${1:-$ROOT/dist/otube-$VERSION.wgt}"
PKG="TVYT000003"
APP="TVYT000003.otubemse"
REMOTE="/home/owner/share/tmp/sdk_tools/tmp/otubemse.wgt"
TVCTL="${TVCTL:-}"

[ -f "$WGT" ] || { echo "missing $WGT (run: npm run build)" >&2; exit 1; }

echo "== install $PKG from $WGT on $TV"
if command -v sdb >/dev/null 2>&1; then
  sdb connect "$TV" >/dev/null 2>&1 || true
  sdb push "$WGT" "$REMOTE"
  sdb shell "0 vd_appinstall $PKG $REMOTE"
else
  [ -n "$TVCTL" ] && [ -f "$TVCTL/sdb.py" ] || {
    echo "no sdb on PATH: set TVCTL to a folder holding sdb.py + sdbrun.py" >&2; exit 1;
  }
  export TV_IP="$TV"
  python3 "$TVCTL/sdb.py" push "$WGT" "$REMOTE" || exit 1
  # vd_appinstall may answer "download failed[16]" on the first try: run it again
  python3 "$TVCTL/sdbrun.py" 40 "vd_appinstall $PKG $REMOTE"
  python3 "$TVCTL/sdbrun.py" 25 "vd_applist" | grep -a -A2 "$PKG" | head -6
fi

echo "== launch"
curl -s -m 8 -X DELETE "http://$TV:8001/api/v2/applications/$APP" >/dev/null
sleep 1
curl -s -m 8 -X POST "http://$TV:8001/api/v2/applications/$APP" -w ' [HTTP %{http_code}]\n'
