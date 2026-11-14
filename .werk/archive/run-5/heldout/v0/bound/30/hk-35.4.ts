import { build, check, events, finish, planned } from "./hk-lib-a.ts";

const p = planned({ check: "werk-no-such-tool-hk --version" });
build(p);
const all = events(p);
const checks = all.filter((e) => /check/.test(String(e.kind)));
const started = checks.filter((e) => e.type === "started");
check(started.length === 1, `the check ran once: ${started.length}`);
const ended = checks.find((e) => e.type === "ended");
check(ended?.result === "red" || /red|fail/.test(String(ended?.result)), `the pass is red / check failed: ${JSON.stringify(ended)}`);
check(/check/.test(String(ended?.gate)), `ended names the check as the gate: ${JSON.stringify(ended)}`);
check(/infrastructure/.test(String(ended?.cause)), `ended shows cause check infrastructure: ${JSON.stringify(ended)}`);
check(!all.some((e) => e.type === "started" && e.kind === "builder-run"), "the check fails before the code runs");
finish();
