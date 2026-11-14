import { existsSync } from "node:fs";
import { join } from "node:path";
import { bareProject, done, ok, werk } from "./lib.ts";

const p = bareProject();
const r = werk(p, ["show"]);
ok(r.code !== 0, `show fails: ${r.code}`);
ok(/no map/i.test(r.err), `error says no map was found: ${r.all}`);
ok(!existsSync(join(p.dir, ".werk")), "nothing was written");
const a = werk(p, ["add", "x", "--title", "X"]);
ok(a.code !== 0 && !existsSync(join(p.dir, ".werk")), `add runs nothing either: ${a.all}`);
done();
