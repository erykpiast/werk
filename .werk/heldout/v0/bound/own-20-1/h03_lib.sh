# Helper for the v0/03 lint tests: a scratch copy of the built repository, made as a git repository.
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/.." && pwd)
. "$here/lib.sh"
fail() { echo "FAIL: $*"; exit 1; }
REPO="$WORK/repo"
mkdir "$REPO"
(cd "$root" && git ls-files -z | xargs -0 tar -cf -) | tar -xf - -C "$REPO"
cp -R "$root/node_modules" "$REPO/node_modules"
cd "$REPO"
git init -q
# A new package, added as a workspace folder: $1 folder, $2 name, $3 extra package-file fields, $4 source text
newpkg() {
  mkdir -p "$1/src"
  printf '{ "name": "%s", "version": "0.0.1", "private": true, "type": "module", "exports": { ".": "./src/index.ts" }%s }\n' "$2" "$3" > "$1/package.json"
  printf '%s\n' "$4" > "$1/src/index.ts"
}
# Keep make from running an install for the changed package files
settle() { touch node_modules/.installed; }
