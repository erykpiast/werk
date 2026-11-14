import { build, check, finish, flag, project, readyTicket, records, script, sessionLog } from "./hl-lib.ts";
const p = project();
readyTicket(p);
const sc = script(p, { builder: { replies: [[{ run: { command: "echo a" } }, { wait: { ms: 5000 } }], [{ run: { command: "echo b" } }, { wait: { ms: 1000 } }]] }, classifier: { replies: [[{ event: { type: "assistant", text: "looping: same calls" } }], [{ event: { type: "assistant", text: "not looping" } }]] } });
build(p, "t1", sc, { WERK_CAP_MS: "500", WERK_LOOP_MS: "150" });
const log = sessionLog(p);
check(/cancel[^\n]*looping/i.test(log), `cancel with the classifier reason: ${log.slice(0, 300)}`);
check(/extra stretch|stretch/i.test(log), "extra stretch for the second pass");
finish();
