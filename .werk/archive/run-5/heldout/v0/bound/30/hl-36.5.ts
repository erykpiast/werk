import { build, check, finish, flag, project, readyTicket, records, script, sessionLog } from "./hl-lib.ts";
const p = project();
readyTicket(p);
const sc = script(p, { builder: { replies: [[{ run: { command: "werk add scratch-card --title Scratch --why w --parent how" } }]] } });
build(p, "t1", sc);
check(!require("node:fs").readFileSync(p.mapLog, "utf8").includes("scratch-card"), "the new card is not in the real map");
finish();
