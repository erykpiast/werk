import { build, check, finish, flag, project, readyTicket, records, script, sessionLog } from "./hl-lib.ts";
const p = project();
readyTicket(p);
const sc = script(p, { builder: { replies: [[{ spawn: { command: "sleep 30" } }, { wait: { ms: 3000 } }, { event: { type: "assistant", text: "next" } }]] } });
build(p, "t1", sc, { WERK_SILENCE_MS: "400" });
const log = sessionLog(p);
check(/cancelled the tool call/i.test(log) && !/cancelled the session/i.test(log), `call cancelled, session kept: ${log.slice(0, 300)}`);
check(/samples/i.test(log), "sample counts in the log");
finish();
