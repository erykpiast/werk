import { done, ok, project, run, show, werk } from "./r-lib.ts";
const p = project();
run(p, ["add", "c", "--title", "T", "--body", "b", "--parent", "what", "--who", "me"]);
run(p, ["kill", "c", "--form", "revisit"]);
const r = werk(p, ["status", "c", "decided"]);
ok(r.code === 0, "status exits 0: " + r.all);
ok(/decided\)?\]$/.test(show(p, "c").out.split("\n")[0]), "show shows decided: " + show(p, "c").out);
done();
