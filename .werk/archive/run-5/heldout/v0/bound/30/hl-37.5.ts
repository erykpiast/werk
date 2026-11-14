import { build, check, finish, project, readyTicket, script } from "./hl-lib.ts";
const p = project();
readyTicket(p);
const sc = script(p, { builder: { replies: [[]] } });
const r = build(p, "t1", sc, {}, ["--cap", "2000", "--agents", "8"]);
check(/\b900\b/.test(r.all), `the command runs with a cap of 900 seconds: ${r.all.slice(0, 200)}`);
check(/\b5\b/.test(r.all), "at most 5 agents at once");
finish();
