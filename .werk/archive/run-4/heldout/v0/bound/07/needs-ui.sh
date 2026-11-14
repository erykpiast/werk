# Usage: needs-ui.sh <what the step reaches>. Fails while the product has no server to open a page or chat.
cd "$(dirname "$0")/.." || exit 1
if grep -q "has no server yet" package.json || [ ! -e server/serve.ts ] && [ ! -e server/main.ts ]; then
  echo "no werk server: cannot reach $1"; exit 1
fi
echo "server exists; write the browser test for $1"; exit 1
