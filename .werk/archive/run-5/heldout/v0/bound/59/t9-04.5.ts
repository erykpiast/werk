import { done, ok, bareRepo, werk } from "./t9-lib.ts";
import { existsSync } from "node:fs";
import { join } from "node:path";

const p = bareRepo(); // a git repository with no map; no map above it either
const r = werk(p, ["show"]);
ok(r.code !== 0, `show fails, got ${r.code}`);
ok(/no map/i.test(r.all), `error says no map was found: ${r.all}`);
ok(!existsSync(join(p.dir, ".werk")), "no verb ran: no map was made");
done();
