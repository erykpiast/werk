#!/bin/sh
. "$(dirname "$0")/lib.sh"
mkdir fakebin
printf '#!/bin/sh\n[ "$1" = "--version" ] && echo 9.9.9 && exit 0\necho FAKE-BUN-RAN >&2; touch "%s/ran"; exit 0\n' "$WORK" > fakebin/bun
chmod +x fakebin/bun
pinned=$(cat .bun-version)
rc=0
for t in lint test; do
  out=$(PATH="$WORK/fakebin:$PATH" make $t 2>&1); code=$?
  echo "$out"
  [ $code -ne 0 ] || { echo "make $t exited 0"; rc=1; }
  [ ! -e ran ] || { echo "make $t ran bun"; rc=1; }
  echo "$out" | grep -q "9.9.9" || { echo "no installed version"; rc=1; }
  echo "$out" | grep -q "$pinned" || { echo "no pinned version"; rc=1; }
  echo "$out" | grep -qi "install" || { echo "no install hint"; rc=1; }
done
exit $rc
