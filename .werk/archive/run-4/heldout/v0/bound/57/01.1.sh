set -u
. "$(dirname "$0")/lib.sh"
fresh_clone
for t in lint typecheck test test-coverage; do make $t >out.$t 2>&1 || { echo "make $t failed"; cat out.$t; exit 1; }; done
grep -E '^ok +server/count-label\.ts: *[0-9.]+%' out.test-coverage > line || { echo "no coverage line for sample pure file"; cat out.test-coverage; exit 1; }
p=$(sed -E 's/.*: *([0-9.]+)%.*/\1/' line)
awk -v p="$p" 'BEGIN{exit !(p>=90)}' || { echo "coverage $p < 90"; exit 1; }
