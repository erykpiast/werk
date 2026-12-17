#!/bin/sh
. "$(dirname "$0")/repo_lib.sh"
cd "$ROOT"
Y=.github/workflows/ci.yml
git ls-files --error-unmatch $Y >/dev/null || fail "no tracked workflow"
bun -e '
const fs=require("fs");const y=Bun.YAML.parse(fs.readFileSync(process.argv[1],"utf8"));
const f=(m)=>{console.log("FAIL: "+m);process.exit(1)};
const on=y.on??y[true];
if(!on?.push?.branches?.includes("main"))f("no push trigger on main");
if(!("pull_request" in on))f("no pull_request trigger");
const steps=Object.values(y.jobs).flatMap(j=>{if(j["continue-on-error"])f("job continue-on-error");if(!/ubuntu|macos/.test(j["runs-on"]))f("runner "+j["runs-on"]);return j.steps});
if(steps.some(s=>s["continue-on-error"]))f("a step has continue-on-error");
const runs=steps.map(s=>s.run).filter(Boolean);
const bun=steps.find(s=>/setup-bun/.test(s.uses??""));
if(!bun)f("no setup-bun step");
const ver=bun.with?.["bun-version"]??null, vf=bun.with?.["bun-version-file"];
const pinned=ver&&/^\d+\.\d+\.\d+$/.test(ver)?ver:(vf?fs.readFileSync(vf,"utf8").trim():null);
if(!pinned||!/^\d+\.\d+\.\d+$/.test(pinned))f("bun version not pinned: "+JSON.stringify(bun.with));
if(pinned!==JSON.parse(fs.readFileSync("package.json","utf8")).engines.bun)f("pinned bun "+pinned+" differs from engines.bun");
const mk=fs.readFileSync("Makefile","utf8");
const deps=runs.some(r=>r==="make deps"&&/bun install --frozen-lockfile/.test(mk))||runs.some(r=>/bun install --frozen-lockfile/.test(r));
if(!deps)f("packages are not installed from the lock file");
for(const t of ["lint","typecheck","smoke","e2e"])if(!runs.some(r=>new RegExp("^make "+t+"$").test(r)))f("no step runs make "+t);
if(!runs.some(r=>/^make test(-coverage)?$/.test(r)))f("no step runs the tests");
const chk=runs.filter(r=>/^make (lint|typecheck|test|test-coverage|smoke|e2e)$/.test(r));
if(new Set(chk).size!==chk.length)f("duplicate check steps");
console.log("PASS: pinned bun",pinned,"; run steps:",JSON.stringify(runs))
' "$Y" 2>&1 | grep -v "directory mismatch" | tee "$SCRATCH/o"
grep -q '^PASS' "$SCRATCH/o" || exit 1
# the smoke check itself: starts werk once and sees it serve its map
r=$(timeout 150 bun tools/smoke.ts 2>&1); rc=$?
echo "$r"; [ $rc -eq 0 ] || fail "tools/smoke.ts exit $rc"
echo "$r" | grep -q 'werk serves its map' || fail "smoke did not report serving"
echo PASS
