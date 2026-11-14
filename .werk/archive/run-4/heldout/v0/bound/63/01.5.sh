set -u
. "$(dirname "$0")/lib.sh"
fresh_clone
rm server/count-label.test.ts
out=$(make test-coverage 2>&1); rc=$?
[ $rc -ne 0 ] || { echo "coverage exit 0 without test"; exit 1; }
echo "$out" | grep -q "server/count-label.test.ts" || { echo "missing test file not named: $out"; exit 1; }
git -C "$ROOT" show HEAD:server/count-label.test.ts > server/count-label.test.ts
cat > server/bad-type.ts <<'EOS'
export const n: number = "text";
EOS
make typecheck >/dev/null 2>&1 && { echo "typecheck passed with type error"; exit 1; }
rm server/bad-type.ts
cat > server/bad-lint.ts <<'EOS'
export function g(x: any) {
  return x;
}
EOS
make lint >/dev/null 2>&1 && { echo "lint passed with lint error"; exit 1; }
exit 0
