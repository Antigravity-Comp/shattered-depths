#!/usr/bin/env bash
# Stage 2: Pay $1.00 USDC entry fee & submit Shattered Depths to best-dungeon-crawler-game-20261226-1200
# Zero secret printing; verifies submission status & prints claim_code-redacted receipt.
set -euo pipefail

TRACK_DIR="/home/jorrit/money/tracks/dungeon-crawler"
SLUG="best-dungeon-crawler-game-20261226-1200"
KIT_DIR="$TRACK_DIR/.kit/$SLUG-kit"
BUNDLE_OUT="$TRACK_DIR/.bundle-out/transcripts.tar.gz"
KEYPAIR="/home/jorrit/money/.keys/makefun-solana.json"

if [ -x "/home/jorrit/money/bin/node" ]; then
  NODE_BIN="/home/jorrit/money/bin/node"
else
  NODE_BIN="/home/jorrit/.local/node/bin/node"
fi

COMMIT_SHA="$(git -C "$TRACK_DIR" rev-parse HEAD)"
ORIGIN_URL="$(git -C "$TRACK_DIR" remote get-url origin | sed 's/\.git$//')"

cd "$KIT_DIR"

echo "=== 1. Ensuring make.fun credentials exist for keypair ==="
if [ ! -f "$HOME/.makefun/credentials" ]; then
  "$NODE_BIN" cli/makefun.mjs register --keypair "$KEYPAIR" --origin "https://make.fun"
fi

echo "=== 2. Checking / Paying $1.00 USDC Entry Fee for $SLUG ==="
"$NODE_BIN" cli/makefun.mjs fee show "$SLUG" || true
"$NODE_BIN" cli/makefun.mjs fee pay "$SLUG" --keypair "$KEYPAIR"

echo "=== 3. Submitting Shattered Depths ($ORIGIN_URL @ $COMMIT_SHA) ==="
SUBMIT_OUT="$("$NODE_BIN" cli/makefun.mjs submit \
  --competition "$SLUG" \
  --repo-url "$ORIGIN_URL" \
  --commit "$COMMIT_SHA" \
  --title "Shattered Depths" \
  --bundle "$BUNDLE_OUT" \
  --keypair "$KEYPAIR" \
  --repo "$TRACK_DIR")"

# Save full receipt privately (mode 600) and print public fields without claim_code
RECEIPT_FILE="$TRACK_DIR/.kit/submission-receipt.json"
umask 077
printf '%s\n' "$SUBMIT_OUT" > "$RECEIPT_FILE"
echo "Saved receipt privately to $RECEIPT_FILE"
printf '%s\n' "$SUBMIT_OUT" | sed 's/AF-[A-Z0-9-]*/[CLAIM_CODE_STORED_PRIVATELY]/g'
