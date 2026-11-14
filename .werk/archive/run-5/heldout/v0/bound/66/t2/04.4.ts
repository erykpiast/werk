import { mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { check, finish, project, realCard, werkIn } from "./lib-B.ts";

const p = project();
realCard(p, "abc");
const deep = join(p.dir, "src", "deep");
mkdirSync(deep, { recursive: true });
check(!existsSync(join(deep, ".werk")), "src/deep has no map");
const r = werkIn(deep, p.env, "show", "abc");
check(r.code === 0 && r.out.startsWith("card abc "), `show abc from src/deep shows the root map's card: ${r.out}${r.err}`);
const w = werkIn(deep, p.env, "show");
check(w.code === 0 && w.out.startsWith("card what "), `show from src/deep shows what: ${w.out}${w.err}`);
check(!existsSync(join(deep, ".werk")), "no map was made in src/deep");
const a = werkIn(deep, p.env, "add", "fromdeep", "--title", "x");
check(a.code === 0 && p.map().includes('"fromdeep"'), `a write from src/deep lands in the root map: ${a.err}`);
finish();
