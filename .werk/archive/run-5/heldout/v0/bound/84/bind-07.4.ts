import { check, finish, need, project } from "./bind-lib.ts";
const p = project();
need(p.werk("add", "charge-per-seat", "--title", "Charge per seat").code === 0, "propose");
const before = p.map();
const r = p.werk("accept", "charge-per-seat");
check(r.code === 1, `accept without --actor you exits 1, got ${r.code}`);
check(/proposed \(ghost/.test(p.show("charge-per-seat")), "the card is still a ghost");
check(p.map() === before, "the map has no new events");
finish();
