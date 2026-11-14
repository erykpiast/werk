import { check, eventLines, finish, ghostCard, isGhost, project } from "./lib-C.ts";
const p = project();
ghostCard(p, "seat", "Charge per seat", "what");
const n = eventLines(p).length;
const r = p.werk("accept", "seat");
check(r.code === 1, `exit code 1, got ${r.code}: ${r.err}${r.out}`);
check(isGhost(p, "seat"), "seat is still a ghost");
check(eventLines(p).length === n, "the map has new events");
finish();
