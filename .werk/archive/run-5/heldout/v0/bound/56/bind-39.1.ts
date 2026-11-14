import { check, finish, project, repo, tmp } from "./bind-lib.ts";
const p = project();
const r = repo(tmp(), "target-repo");
const set = p.werk("target", r);
check(set.code === 0, `werk accepts the path: ${set.code} ${set.err}`);
const got = p.werk("target");
check(got.code === 0 && got.out.trim() === r, `werk prints the path ${r}: ${got.out}${got.err}`);
finish();
