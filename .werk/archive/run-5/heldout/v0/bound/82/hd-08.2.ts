import { check, finish, need, project } from "./hd-lib.ts";
const p = project();
p.decided("root");
p.card("c", ["--parent", "root", "--who", "me"]);
need(p.werk("kill", "c", "--form", "revisit").code === 0, "kill revisit");
const r = p.werk("status", "c", "decided");
check(r.code === 0, `status exits 0, saw ${r.code}: ${r.all}`);
check(/\[decided\]/.test(p.show("c")), `show c decided: ${p.show("c")}`);
finish();
