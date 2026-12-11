#!/usr/bin/env bash
# Render an explainer video's scene compositions and join them into one silent video.
#
# usage: bash scripts/render-scenes.sh <channel>/<video> <draft|delivery> [NN ...]
#   e.g. bash scripts/render-scenes.sh sketchy-money/jensen-huang-scandal delivery
#        bash scripts/render-scenes.sh sketchy-money/jensen-huang-scandal delivery 08 12   (only these scenes)
#
# Scenes:  graphics/compositions/<video>/scene-NN.html
# Output:  projects/<channel>/<video>/work/<quality>/scene-NN.mp4 + joined.mp4
# Scenes not listed keep their existing render, so you can re-render just the ones that changed.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SLUG="${1:?usage: render-scenes.sh <channel>/<video> <draft|delivery> [NN ...]}"; Q="${2:-draft}"; shift 2 || true
VIDEO="${SLUG##*/}"
COMP_DIR="compositions/$VIDEO"
OUT="$ROOT/projects/$SLUG/work/$Q"
[ -d "$ROOT/graphics/$COMP_DIR" ] || { echo "no scenes in graphics/$COMP_DIR"; exit 1; }
mkdir -p "$OUT"
SCENES=("$@")
if [ ${#SCENES[@]} -eq 0 ]; then
  for f in "$ROOT/graphics/$COMP_DIR"/scene-[0-9][0-9].html; do n="${f##*scene-}"; SCENES+=("${n%.html}"); done
fi
cd "$ROOT/graphics"
for n in "${SCENES[@]}"; do
  echo "== $VIDEO scene-$n ($Q)"
  npx -y hyperframes@0.9.52 render -c "$COMP_DIR/scene-$n.html" -o "$OUT/scene-$n.mp4" \
    --format mp4 --quality "$Q" --quiet 2>&1 | grep -viE "static-dedup|non-blocking|404|browserGpuMode|\[INFO\]" || true
done
: > "$OUT/list.txt"
for f in "$OUT"/scene-*.mp4; do echo "file '$(basename "$f")'" >> "$OUT/list.txt"; done
( cd "$OUT" && ffmpeg -v error -y -f concat -safe 0 -i list.txt -c copy joined.mp4 )
echo "joined: projects/$SLUG/work/$Q/joined.mp4 ($(ffprobe -v error -show_entries format=duration -of csv=p=0 "$OUT/joined.mp4") s)"
