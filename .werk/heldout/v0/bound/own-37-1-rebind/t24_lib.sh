# Helper for the v0/24 tests: a work copy of the base project, then a browser script in it.
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/.." && pwd)
. "$here/lib.sh"
run24() {
  export PATH="$root/test/fake-bin:$PATH"
  export PLAYWRIGHT_BROWSERS_PATH="${PLAYWRIGHT_BROWSERS_PATH:-$HOME/Library/Caches/ms-playwright}"
  WERK_ROOT="$root" bun "$here/t24.ts" "$1"
}
