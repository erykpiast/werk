import { check, finish, isDecided, project, run } from "./lib-C.ts";
const p = project();
run(p, "add", "c", "--title", "A card", "--body", "b", "--parent", "what", "--who", "me");
run(p, "kill", "c", "--form", "revisit");
const r = p.werk("status", "c", "decided");
check(r.code === 0, `status exits 0: ${r.err}${r.out}`);
check(isDecided(p, "c"), `show shows decided:\n${p.show("c")}`);
finish();
