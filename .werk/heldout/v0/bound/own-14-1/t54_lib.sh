# Shared helpers for the ticket 54 tests. Run from any folder; ROOT is the checkout root.
ROOT=$(cd "$(dirname "$0")/.." && pwd)
cd "$ROOT" || exit 1
REAL_BUN=$(command -v bun)
SCRATCH=$(mktemp -d)
trap 'rm -rf "$SCRATCH"' EXIT
fail() { echo "FAIL: $*"; exit 1; }
script_flags() { # $1 = package.json script name
  bun -e 'const s=JSON.parse(await Bun.file("package.json").text()).scripts[process.argv[1]]; console.log(s)' "$1"
}
# A bun shim that reports another version and logs every other call.
fake_bun() {
  mkdir -p "$SCRATCH/shim"
  cat > "$SCRATCH/shim/bun" <<SHIM
#!/bin/sh
if [ "\$1" = "--version" ]; then echo 1.0.0; exit 0; fi
echo "\$@" >> "$SCRATCH/bun-calls"
exit 0
SHIM
  chmod +x "$SCRATCH/shim/bun"
  : > "$SCRATCH/bun-calls"
}
no_map_folder() { [ ! -e "$ROOT/.werk" ] || fail "map folder .werk exists in $ROOT"; }
