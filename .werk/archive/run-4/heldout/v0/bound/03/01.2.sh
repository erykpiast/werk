set -u
. "$(dirname "$0")/lib.sh"
fresh_clone
mkdir fakebin; REAL=$(command -v bun)
cat > fakebin/bun <<EOS
#!/bin/sh
if [ "\$1" = "--version" ]; then echo 0.0.1; exit 0; fi
echo "\$@" >> "$W/bun-calls"
exit 0
EOS
chmod +x fakebin/bun
PIN=$(cat .bun-version)
for t in test lint; do
  out=$(PATH="$W/fakebin:$PATH" make $t 2>&1); rc=$?
  [ $rc -ne 0 ] || { echo "make $t exit 0"; exit 1; }
  echo "$out" | grep -q "0.0.1" || { echo "no installed version: $out"; exit 1; }
  echo "$out" | grep -q "$PIN" || { echo "no pinned version: $out"; exit 1; }
  echo "$out" | grep -qi "install" || { echo "no install hint: $out"; exit 1; }
  echo "$out" | grep -q "bun-v$PIN" || { echo "no install command: $out"; exit 1; }
done
[ ! -e bun-calls ] || { echo "bun ran a task:"; cat bun-calls; exit 1; }
