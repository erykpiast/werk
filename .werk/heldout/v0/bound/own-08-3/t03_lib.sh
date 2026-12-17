# Helper for the v0/03 tests: a work copy of the base, a copy of the verbs folder, and a driver.
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/.." && pwd)
. "$here/lib.sh"
cp -R "$root/server/cli/verbs" "$WORK/verbs"
export WERK_VERBS_DIR="$WORK/verbs"
REG="$root/server/cli/registry"
werk() { (cd "$root" && bun "$here/drive.ts" "$@"); }
fail() { echo "FAIL: $*"; exit 1; }
