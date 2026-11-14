import { check, finish, need, project, repo, tmp } from "./hd-lib.ts";
const p = project();
const r = repo(tmp(), "target-repo");
need(p.werk("target").code !== 0, "project must start with no target");
const a = p.werk("target", r);
check(a.code === 0, `target <repo> accepted: code ${a.code} ${a.all}`);
const b = p.werk("target");
check(b.code === 0 && b.out.trim() === r, `target prints ${r}: code ${b.code} out=${b.all}`);
finish();
