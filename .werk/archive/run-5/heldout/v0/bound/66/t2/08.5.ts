import { check, finish, isDecided, isGhost, project, run } from "./lib-C.ts";
const p = project();
// The base map has the decided root cards what and how.
run(p, "add", "base", "--title", "Base", "--body", "b", "--parent", "what", "--who", "me");
run(p, "kill", "base", "--form", "revisit");
run(p, "accept", "base", "--actor", "you");
run(p, "status", "base", "decided");
run(p, "add", "g", "--title", "G", "--body", "b", "--parent", "what", "--who", "you");
run(p, "link", "g", "base", "--type", "depends_on", "--why", "needs the base");
run(p, "add", "g:opt0", "--kind", "option", "--title", "Alt", "--why_not", "worse");
run(p, "link", "g:opt0", "g", "--type", "alternative_to");
run(p, "kill", "g", "--form", "revisit");
check(isGhost(p, "g"), "g is a ghost");
const r = p.werk("status", "g", "decided");
check(r.code === 0, `status exits 0: ${r.err}${r.out}`);
check(isDecided(p, "g"), `show shows decided:\n${p.show("g")}`);
finish();
