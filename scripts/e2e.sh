#!/usr/bin/env bash
# Offline end-to-end run of the WHOLE harness on a throwaway copy of the repo:
# fake (scripted) LLM replies → retry → judge rewrite → compile → validate → REAL Remotion render
# → master → H1–H3 → report. Synthetic media (colour bars + tones). Proves plumbing, not taste.
#
#   bash scripts/e2e.sh
#   CHROME=/usr/bin/google-chrome bash scripts/e2e.sh   # sandboxes without a Remotion Chrome download
set -euo pipefail
REPO="$(cd "$(dirname "$0")/.." && pwd)"
TMP="$(mktemp -d)"
trap 'echo "work dir kept at $TMP"' EXIT
cp -r "$REPO/src" "$REPO/config" "$REPO/prompts" "$REPO/scripts" "$REPO/assets" "$REPO/fixtures" "$REPO/package.json" "$REPO/tsconfig.json" "$TMP/"
ln -s "$REPO/node_modules" "$TMP/node_modules"
mkdir -p "$TMP/knowledge" "$TMP/content" "$TMP/public/_e2e" "$TMP/public/assets/music"
cp "$REPO/fixtures/knowledge/facts.md" "$TMP/knowledge/facts.md"
cp "$REPO/fixtures/harness/briefs.json" "$TMP/content/briefs.json"

FF=${FFMPEG:-ffmpeg}
mk() { "$FF" -nostdin -y -loglevel error -f lavfi -i "$2=size=1080x1920:rate=30" ${4:+-f lavfi -i sine=frequency=330:sample_rate=48000} -t "$3" -c:v libx264 -preset veryfast -pix_fmt yuv420p ${4:+-c:a aac} "$1"; }
mk "$TMP/public/_e2e/order-flow.mp4" testsrc2 4
mk "$TMP/public/_e2e/stock-update.mp4" smptehdbars 4
mk "$TMP/public/_e2e/adonis-why.mp4" testsrc 5 audio
"$FF" -nostdin -y -loglevel error -f lavfi -i "sine=frequency=110:sample_rate=48000" -t 30 -c:a libmp3lame "$TMP/public/assets/music/track-01.mp3"
# The test tone is made right here, so it gets the fixture licence table (the real repo table
# stays empty until Adonis adds real tracks; H8 must keep failing for unlicensed music).
cp "$REPO/fixtures/assets/music/LICENSES.md" "$TMP/assets/music/LICENSES.md"

cd "$TMP"
npx tsx src/harness/cli.ts produce --fake-llm fixtures/harness/fake-llm.json
echo "== report"; cat runs/vid_0001/report.json | head -60
ls -la runs/vid_0001/
