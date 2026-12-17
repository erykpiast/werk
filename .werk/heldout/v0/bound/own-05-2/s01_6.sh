#!/bin/sh
# Runs in the checkout root with a fake bun 1.3.0 first on the PATH.
ROOT=$(cd "$(dirname "$0")/.." && pwd)
FAKE=$(mktemp -d)
trap 'rm -rf "$FAKE"' EXIT
printf '#!/bin/sh\n[ "$1" = "--version" ] && echo 1.3.0 && exit 0\ntouch "%s/ran"; exit 0\n' "$FAKE" > "$FAKE/bun"
chmod +x "$FAKE/bun"
cd "$ROOT" || exit 1
rc=0
for t in test lint; do
  out=$(PATH="$FAKE:$PATH" make $t 2>&1); code=$?
  echo "$out"
  [ $code -ne 0 ] || { echo "make $t exited 0"; rc=1; }
  [ ! -e "$FAKE/ran" ] || { echo "make $t ran bun beyond the version"; rc=1; }
  echo "$out" | grep -q "1\.3\.0" || { echo "make $t: no installed version"; rc=1; }
  echo "$out" | grep -q "1\.4\.1" || { echo "make $t: no required version"; rc=1; }
  echo "$out" | grep -qi "install" || { echo "make $t: no install hint"; rc=1; }
done
exit $rc
