import { build, check, events, finish, ticketProject } from "./ws-lib35.ts";

const p = ticketProject("werk-no-such-tool-7f3a --version");
build(p);
const ev = events(p);
const started = ev.filter((e) => e.type === "started");
const ended = ev.filter((e) => e.type === "ended");
const checks = ended.filter((e) => String(started.find((s) => s.step === e.step)?.kind).includes("check"));
check(checks.length === 1, `the check runs once: ${checks.length}`);
const c = checks[0] as { gate?: { kind?: string }; cause?: string; result?: string } | undefined;
check(c?.gate?.kind === "check", `the ended event names the check as the gate: ${JSON.stringify(c)}`);
check(c?.cause === "check_infrastructure", `the cause is check infrastructure: ${JSON.stringify(c)}`);
check(c?.result === "red", "the pass is red");
check(!started.some((s) => /agent|session|builder/.test(String(s.kind)) && Number(new Date(String(s.at))) > Number(new Date(String(started.find((x) => String(x.kind).includes("check"))?.at)))), "the code did not run after the failed check");
finish();
