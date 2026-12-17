#!/bin/sh
# Step 14.3: server side and pane text, via c14.ts (run from the checkout root).
cd "$(dirname "$0")/.." || exit 1
exec bun .werk-heldout/c14.ts 14.3
