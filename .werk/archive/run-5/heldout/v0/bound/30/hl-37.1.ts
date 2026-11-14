import { build, check, finish, flag, project, readyTicket, records, script, sessionLog } from "./hl-lib.ts";
const p = project();
readyTicket(p);
const sc = script(p, { builder: { replies: [[{ ask: { id: "a1", tool: "Bash", input: { command: "rm -rf x" } } }]] } });
build(p, "t1", sc);
const log = sessionLog(p);
check(/ask[^\n]*Bash[^\n]*deny/i.test(log), `ask line with deny: ${log.slice(0, 300)}`);
check(!/allow/i.test(log), "no allow line");
finish();
