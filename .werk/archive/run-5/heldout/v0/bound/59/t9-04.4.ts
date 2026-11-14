import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { done, ok, project, run, werk } from "./t9-lib.ts";

const p = project();
run(p, ["add", "kid", "--title", "Kid card", "--why", "w", "--body", "b"]);
const deep = join(p.dir, "src/deep");
mkdirSync(deep, { recursive: true });
const r = werk(p, ["show", "kid"], { cwd: deep });
ok(r.code === 0, `show from src/deep exits 0, got ${r.code}: ${r.all}`);
ok(r.out.includes("Kid card"), `shows the card of the root map: ${r.all}`);
const w = werk(p, ["show"], { cwd: deep });
ok(w.code === 0 && /what/.test(w.out), `top card shown: ${w.all}`);
done();
