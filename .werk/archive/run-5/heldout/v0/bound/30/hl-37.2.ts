import { build, check, finish, flag, project, readyTicket, records, script, sessionLog } from "./hl-lib.ts";
const p = project();
readyTicket(p);
const sc = script(p, { builder: { replies: [[{ event: { type: "assistant", text: "x" } }, { wait: { ms: 30000 } }], []] } });
build(p, "t1", sc, { WERK_SILENCE_MS: "400" });
const log = sessionLog(p);
check(/cancel[^\n]*silence/i.test(log), `cancel line with silence: ${log.slice(0, 300)}`);
check(/silent/i.test(JSON.stringify(records(sc))), "the next brief says the last pass went silent");
finish();
