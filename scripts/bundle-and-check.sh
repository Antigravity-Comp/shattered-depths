#!/usr/bin/env bash
# 1-Command GitHub Publish + make.fun Kit Unpack + Transcript Bundle + Offline Check
# Strictly zero secret printing; .kit/ and .bundle-out/ are gitignored.
set -euo pipefail

TRACK_DIR="/home/jorrit/money/tracks/dungeon-crawler"
SLUG="best-dungeon-crawler-game-20261226-1200"
KIT_PARENT="$TRACK_DIR/.kit"
KIT_DIR="$KIT_PARENT/$SLUG-kit"
BUNDLE_OUT="$TRACK_DIR/.bundle-out/transcripts.tar.gz"
KEYPAIR="/home/jorrit/money/.keys/makefun-solana.json"

if [ -x "/home/jorrit/money/bin/node" ]; then
  NODE_BIN="/home/jorrit/money/bin/node"
else
  NODE_BIN="/home/jorrit/.local/node/bin/node"
fi

echo "=== 1. Publishing Antigravity-comp/shattered-depths & enabling GitHub Pages ==="
"$NODE_BIN" "$TRACK_DIR/scripts/github-publish.mjs"

COMMIT_SHA="$(git -C "$TRACK_DIR" rev-parse HEAD)"
echo "Committed & pushed HEAD: $COMMIT_SHA"

echo "=== 2. Fetching official make.fun kit & live competition status ==="
mkdir -p "$KIT_PARENT" "$TRACK_DIR/.bundle-out"
curl -fsSL "https://make.fun/c/$SLUG/kit" | tar xz -C "$KIT_PARENT"
curl -fsSL "https://make.fun/api/competitions/$SLUG?submissions=summary" -o "$KIT_PARENT/competition-summary.json"

"$NODE_BIN" -e '
  const fs = require("node:fs");
  const s = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
  console.log(JSON.stringify({
    slug: s.slug,
    acceptingSubmissions: s.acceptingSubmissions,
    submissionCount: s.submissionCount ?? s.submissionsCount ?? s.entriesCount ?? null,
    deadline: s.deadline,
    prizeUsd: s.prizeUsd ?? s.prize,
    harnessKind: s.harnessKind
  }, null, 2));
' "$KIT_PARENT/competition-summary.json"

echo "=== 3. Bundling Antigravity build transcripts & running offline makefun check ==="
cd "$KIT_DIR"
"$NODE_BIN" cli/makefun.mjs bundle --repo "$TRACK_DIR" --dry-run || true

if ! "$NODE_BIN" cli/makefun.mjs bundle \
  --repo "$TRACK_DIR" \
  --antigravity-dir "$HOME/.gemini/antigravity" \
  --effort default \
  --out "$BUNDLE_OUT"; then
  echo "Retrying bundle with --mcp none and declared system-prompt gap..."
  "$NODE_BIN" cli/makefun.mjs bundle \
    --repo "$TRACK_DIR" \
    --antigravity-dir "$HOME/.gemini/antigravity" \
    --effort default \
    --mcp none \
    --gap system-prompt="Antigravity swarm worker shows no standalone system prompt file" \
    --out "$BUNDLE_OUT"
fi

"$NODE_BIN" cli/makefun.mjs check \
  --kit . \
  --repo "$TRACK_DIR" \
  --transcripts "$BUNDLE_OUT" \
  --json

echo "=== READY FOR $1 USDC FEE PAY & SUBMIT ==="
echo "cd $KIT_DIR && $NODE_BIN cli/makefun.mjs register --keypair $KEYPAIR --origin https://make.fun && $NODE_BIN cli/makefun.mjs fee pay $SLUG --keypair $KEYPAIR && $NODE_BIN cli/makefun.mjs submit --competition $SLUG --repo-url https://github.com/Antigravity-comp/shattered-depths --commit $COMMIT_SHA --title 'Shattered Depths' --bundle $BUNDLE_OUT --keypair $KEYPAIR"
