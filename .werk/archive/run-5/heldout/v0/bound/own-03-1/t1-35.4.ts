import { check, finish, need, planned, project, seedBoard, targetRepo } from "./t1-lib.ts";
import { pipelineEvents } from "./t1-lib35.ts";

// A ticket whose check needs a tool that is not installed.
const p = project();
seedBoard(p, [planned("app/01")]);
need(p.werk("target", targetRepo()).code === 0, "target set");
const b = p.werk("build", "app/01");
need(b.code !== 127 && !/unknown verb/i.test(b.all), `werk starts a build of the ticket: ${b.code} ${b.all.slice(0, 200)}`);
const ev = pipelineEvents(p);
const checks = ev.filter((e) => e.type === "started" && e.kind === "check");
check(checks.length === 1, `the check runs once: ${checks.length}`);
const end = ev.find((e) => e.type === "ended" && e.step === checks[0]?.step);
check((end?.gate as { kind?: string; name?: string } | undefined)?.kind === "check", "the ended event names the check as the gate");
check(end?.cause === "check_infrastructure", "the ended event shows the cause check_infrastructure");
check(end?.result === "red", "the pass is red");
finish();
