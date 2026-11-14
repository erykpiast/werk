import { done, ok, project, run, werk } from "./t9-lib.ts";
import { isDecided } from "./t9c-lib.ts";
const p = project();
run(p, ["add", "c", "--title", "Card", "--body", "Body", "--who", "me"]);
run(p, ["kill", "c", "--form", "revisit"]);
const r = werk(p, ["status", "c", "decided"]);
ok(r.code === 0, `status exits 0: ${r.all}`);
ok(isDecided(p, "c"), "show says decided");
done();
