import { check, finish, project, repo, tmp } from "./bb-H-lib.ts";
const p = project();
const r = repo(tmp(), "target-repo");
const a = p.werk("target", r);
check(a.code === 0, `accepts the path: ${a.code} ${a.err}`);
const b = p.werk("target");
check(b.code === 0 && b.out.trim() === r, `prints the repo path ${r}: ${b.code} ${b.out}${b.err}`);
finish();
