import { check, project, werk } from "./z-lib.ts";
const proj = project();
check(werk(["init"], proj.env).code === 0, "init failed");
const r = werk(["ticket", "check", "no-such-tickets"], proj.env);
check(r.code === 2, `exit ${r.code}\n${r.out}`);
check(/cannot/i.test(r.out), "no message that the checks cannot run:\n" + r.out);
check(!/\bpass/i.test(r.out) && !/\b0 failures?\b/.test(r.out), "output reports a pass or zero count:\n" + r.out);
