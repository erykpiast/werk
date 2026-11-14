import { done, ok, project, repo, werk } from "./lib-g5.ts";
const p = project();
const r0 = repo("main", true);
let r = werk(p, ["target", r0]);
ok(r.code === 0, "werk accepts the path: " + r.all);
r = werk(p, ["target"]);
ok(r.code === 0 && r.out.trim() === r0, "werk prints the path: " + r.all);
done();
