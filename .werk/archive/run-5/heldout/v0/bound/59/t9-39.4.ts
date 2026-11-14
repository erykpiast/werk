import { done, ok, project, werk } from "./t9-lib.ts";
import { repo } from "./t9-f-lib.ts";
const p = project();
const r0 = repo("main", false);
let r = werk(p, ["target", r0]);
ok(r.code === 0, `werk accepts the fresh repository: ${r.all}`);
r = werk(p, ["target"]);
ok(r.code === 0 && r.out.trim() === r0, `werk prints the path: ${r.all}`);
done();
