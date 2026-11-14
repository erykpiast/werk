# Usage: run-bound.sh <test file in .werk-heldout>. Runs one bound test in a clean copy of the committed tree with locked packages.
set -u
HELD="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(dirname "$HELD")"
W="$(cd -P "$(mktemp -d)" && pwd -P)"
trap 'rm -rf "$W"' EXIT
git -C "$ROOT" archive HEAD | tar -x -C "$W"
mkdir -p "$W/.werk-heldout"
cp "$HELD"/*.ts "$W/.werk-heldout/"
cd "$W" || exit 1
bun install --frozen-lockfile >/dev/null 2>&1 || { echo "bun install failed"; exit 1; }
CI=true bun test --timeout=120000 "./.werk-heldout/$1" -t "${2:-}"
