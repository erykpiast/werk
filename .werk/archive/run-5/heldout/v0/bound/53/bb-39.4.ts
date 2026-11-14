import { check, finish, git, project, repo, tmp } from "./bb-H-lib.ts";
const p = project();
const r = repo(tmp(), "fresh", "main", false);
check(git(r, "symbolic-ref", "HEAD") === "refs/heads/main", "HEAD names main");
const a = p.werk("target", r);
check(a.code === 0, `accepts: ${a.code} ${a.err}`);
const b = p.werk("target");
check(b.code === 0 && b.out.trim() === r, `prints path: ${b.out}${b.err}`);
finish();
