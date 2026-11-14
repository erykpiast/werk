set -u
. "$(dirname "$0")/lib.sh"
fresh_clone
out=$(make 2>&1) || { echo "make failed: $out"; exit 1; }
for t in lint typecheck test test-coverage fix; do
  echo "$out" | grep -E "^$t +[^ ]" >/dev/null || { echo "missing $t: $out"; exit 1; }
done
# every target in the Makefile has a described line
for t in $(grep -oE '^[a-z0-9-]+:.*## ' Makefile | cut -d: -f1); do
  echo "$out" | grep -E "^$t +[^ ]" >/dev/null || { echo "missing $t"; exit 1; }
done
