set -u
. "$(dirname "$0")/lib.sh"
fresh_clone
cat > server/messy.ts <<'EOS'
import { join } from "node:path";
export function f(a: number) {
      return a +    1;
}
EOS
make fix >fix.out 2>&1 || { echo "make fix failed"; cat fix.out; exit 1; }
grep -q "node:path" server/messy.ts && { echo "unused import remains"; cat server/messy.ts; exit 1; }
grep -qE '^      return' server/messy.ts && { echo "indent not fixed"; cat server/messy.ts; exit 1; }
grep -qE '^  return a \+ 1;' server/messy.ts || { echo "not formatted"; cat server/messy.ts; exit 1; }
make lint >lint.out 2>&1 || { echo "lint fails after fix"; cat lint.out; exit 1; }
