import { readFileSync } from "node:fs";
import { check, finish, need, project } from "./hs-lib.ts";

const p = project();
p.card("p");
p.card("c", ["--parent", "p"]);
p.card("c1", ["--parent", "c"]);
const log = () => readFileSync(p.mapLog, "utf8");
const before = log();
const top = p.werk("remove", "what", "--actor", "you");
check(top.code !== 0 && /cannot be removed/.test(top.all), `the removal of what is refused with the rule:\n${top.all}`);
check(log() === before, "the map is unchanged");

need(p.werk("remove", "p", "--actor", "you").code === 0, "the person removes P");
const r = p.werk("restore", "c");
check(r.code !== 0 && /restore p/.test(r.all), `the restore of C is refused and names P as the card to restore first:\n${r.all}`);
check(p.werk("show", "c").code !== 0 && p.werk("show", "c1").code !== 0, "C and C1 are still out");
const back = p.werk("restore", "p");
check(back.code === 0, `restore P works: ${back.all}`);
check(p.werk("show", "p").code === 0 && p.werk("show", "c").code === 0 && p.werk("show", "c1").code === 0, "P, C and C1 are back in the map");
finish();
