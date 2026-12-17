#!/bin/sh
root=$(cd "$(dirname "$0")/.." && pwd)
WERK_ROOT="$root" exec bun "$root/.werk-heldout/t52.ts" 52.2
