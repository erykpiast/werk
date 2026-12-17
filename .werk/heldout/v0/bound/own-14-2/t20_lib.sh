# Helper for the v0/20 tests: a work copy of the base project, then a browser script in it.
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/.." && pwd)
. "$here/lib.sh"
# usage: run20 <scenario>; the script gets the checkout root and works in the copy ($PWD).
run20() {
  export PATH="$root/test/fake-bin:$PATH"
  export PLAYWRIGHT_BROWSERS_PATH="${PLAYWRIGHT_BROWSERS_PATH:-$HOME/Library/Caches/ms-playwright}"
  WERK_ROOT="$root" bun "$here/t20.ts" "$1"
}
