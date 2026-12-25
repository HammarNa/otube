#!/usr/bin/env bash
# tools/icons.sh — render the packaged icons from an SVG under assets/.
#
#   tools/icons.sh                                   # assets/icon.svg
#   tools/icons.sh assets/icon-christmas.svg         # the Christmas edition
#
# Outputs (checked in, so a build never needs the renderer):
#   icon.png          1024x1024  <icon src> of config.xml
#   icon-512x423.png  512x423    logo image for store listings (tile colour, centred)
#
# Needs rsvg-convert (librsvg). The SVG outlines its text: no font is required.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC="${1:-$ROOT/assets/icon.svg}"
[ -f "$SRC" ] || SRC="$ROOT/$SRC"
[ -f "$SRC" ] || { echo "no such SVG: ${1:-assets/icon.svg}" >&2; exit 1; }
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

rsvg-convert -w 1024 -h 1024 "$SRC" -o "$ROOT/icon.png"

# Store logo: the same artwork centred on a 512x423 tile (icon inlined, so no
# external image reference to resolve).
python3 - "$SRC" "$TMP/wide.svg" <<'PY'
import re, sys
src = open(sys.argv[1], encoding="utf-8").read()
inner = re.sub(r"^.*?<svg[^>]*>", "", src, flags=re.S)
inner = re.sub(r"</svg>\s*$", "", inner)
k = 423.0 / 1024.0
out = ('<svg xmlns="http://www.w3.org/2000/svg" width="512" height="423">'
       '<rect width="512" height="423" fill="#0B0B0C"/>'
       '<g transform="translate(%.2f 0) scale(%.6f)">%s</g></svg>' % ((512 - 423) / 2.0, k, inner))
open(sys.argv[2], "w", encoding="utf-8").write(out)
PY
rsvg-convert "$TMP/wide.svg" -o "$ROOT/icon-512x423.png"

echo "icon.png           $(wc -c < "$ROOT/icon.png") bytes"
echo "icon-512x423.png   $(wc -c < "$ROOT/icon-512x423.png") bytes"
