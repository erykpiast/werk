import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { done, ok, project, run, werk } from "./lib.ts";

const p = project();
run(p, ["add", "abc", "--title", "Distinct card", "--why", "w"]);
run(p, ["accept", "abc", "--actor", "you"]);
const deep = join(p.dir, "src/deep");
mkdirSync(deep, { recursive: true });
const r = werk(p, ["search", "distinct"], {}, deep);
ok(r.code === 0, `search from src/deep exits 0: ${r.all}`);
ok(/abc/.test(r.out), `shows the cards of the root map: ${r.all}`);
const s = werk(p, ["show", "abc"], {}, deep);
ok(s.code === 0 && s.out.includes("Distinct card"), `show abc from src/deep: ${s.all}`);
done();
