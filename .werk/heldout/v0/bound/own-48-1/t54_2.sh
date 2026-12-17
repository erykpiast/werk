#!/bin/sh
. "$(dirname "$0")/t54_lib.sh"
# Scan every test file for per-test limits: setTimeout-style calls, a trailing number on test(), or a timeout option on a test.
bun -e '
import { Glob } from "bun";
const bad = [];
const seen = [];
for await (const f of new Glob("{server,client,test,e2e,scripts}/**/*.{test,e2e,spec}.{ts,tsx}").scan(".")) {
  const lines = (await Bun.file(f).text()).split("\n");
  lines.forEach((l, i) => {
    if (/setDefaultTimeout|setTimeout\(\s*[0-9]|test\.setTimeout|jest\.setTimeout|vi\.setConfig/.test(l) && !/globalThis|window\./.test(l)) seen.push(`${f}:${i+1}: ${l.trim()}`);
    const m = l.match(/^\s*\}\s*,\s*([0-9_]+)\s*\)\s*;?\s*$/) ?? l.match(/\b(?:test|it)\([^)]*\{\s*timeout:\s*([0-9_]+)/) ?? l.match(/test\.setTimeout\(\s*([0-9_]+)/) ?? l.match(/setDefaultTimeout\(\s*([0-9_]+)/);
    if (m) { seen.push(`${f}:${i+1}: ${l.trim()}`); if (Number(m[1].replace(/_/g, "")) > 15000) bad.push(`${f}:${i+1}: ${l.trim()}`); }
  });
}
console.log("limits found:", seen.length); seen.forEach((s) => console.log(" ", s));
if (bad.length) { console.log("ABOVE 15s:"); bad.forEach((s) => console.log(" ", s)); process.exit(1); }
' || fail "a test file sets a limit above 15 seconds"
cov=$(script_flags test:coverage); echo "coverage script: $cov"
make test-coverage >"$SCRATCH/cov.log" 2>&1 || { tail -40 "$SCRATCH/cov.log"; fail "make test-coverage failed"; }
tail -5 "$SCRATCH/cov.log"
# The coverage run must use four workers and the 15-second limit: check the script it starts.
body=$(cat "$ROOT/scripts/coverage.ts")
case "$body" in *--timeout=15000*) ;; *) fail "coverage run has no 15-second limit";; esac
case "$body$cov" in *--parallel=4*) ;; *) fail "coverage run does not use four parallel workers";; esac
echo PASS
