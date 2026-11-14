import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { check, finish } from "./hs-lib.ts";
import { build, pipelineEvents, ticketProject } from "./hs-lib35.ts";

const p = ticketProject();
// A ticket whose check needs a tool that is not installed.
mkdirSync(join(p.dir, ".werk", "tickets"), { recursive: true });
writeFileSync(join(p.dir, ".werk", "tickets", "01.md"), "title: A ticket\ncites: what\nblocked_by:\nstories: 1\ntouches: none\n\n## What to build\n\nNothing.\n\n## Acceptance criteria\n\n- [ ] Nothing.\n\n## Checks\n\n- `werk-held-out-missing-tool --run`\n");
build(p);
const events = pipelineEvents(p);
const kindOf = (step: string) => events.find((e) => e.type === "started" && e.step === step)?.kind;
const checks = events.filter((e) => e.type === "started" && e.kind === "check");
check(checks.length === 1, `the check does not run a second time (it started ${checks.length} times)`);
const ended = events.find((e) => e.type === "ended" && kindOf(e.step) === "check");
check(ended?.result === "red" && ended?.gate?.kind === "check", `the ended event of the check is red and names the check as the gate: ${JSON.stringify(ended)}`);
check(ended?.cause === "check_infrastructure", `the ended event shows the cause check infrastructure: ${JSON.stringify(ended)}`);
const pass = events.find((e) => e.type === "ended" && kindOf(e.step) === "pass");
check(pass?.result === "red", `the pass is red: ${JSON.stringify(pass)}`);
finish();
