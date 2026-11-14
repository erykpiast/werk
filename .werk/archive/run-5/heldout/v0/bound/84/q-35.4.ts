import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { done, ok } from "./q-lib.ts";
import { build, buildProject, folded } from "./q-lib35.ts";
const p = buildProject();
// The ticket's check needs a tool that is not installed.
writeFileSync(join(p.dir, "tickets.md"), "## Checks\n\n- `no-such-tool-werk-heldout --run`\n");
build(p);
const { steps } = folded(p);
const checks = steps.filter((s) => s.kind === "check");
ok(checks.length === 1, "the check runs once, not a second time: " + checks.length);
const e = checks[0]?.ended;
ok(e?.gate?.kind === "check", "the ended event names the check as the gate: " + JSON.stringify(e?.gate));
ok(e?.cause === "check_infrastructure", "the cause is check_infrastructure: " + e?.cause);
ok(steps.find((s) => s.kind === "pass")?.ended?.result === "red", "the pass is red");
done();
