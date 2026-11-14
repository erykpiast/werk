import { check, finish, project, repo, tmp } from "./bind-lib.ts";
const p = project();
const r = repo(tmp(), "fresh", "main", false);
const set = p.werk("target", r);
check(set.code === 0, `werk accepts a repository with no commit whose HEAD names main: ${set.code} ${set.err}`);
const got = p.werk("target");
check(got.out.trim() === r, `werk prints the path: ${got.out}${got.err}`);
finish();
