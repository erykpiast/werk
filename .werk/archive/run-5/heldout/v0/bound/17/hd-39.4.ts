import { check, finish, git, need, project, repo, tmp } from "./hd-lib.ts";
const p = project();
const r = repo(tmp(), "fresh", false);
need(git(r, "symbolic-ref", "--short", "HEAD") === "main", "HEAD names main");
const a = p.werk("target", r);
check(a.code === 0, `fresh repo accepted: code ${a.code} ${a.all}`);
const b = p.werk("target");
check(b.code === 0 && b.out.trim() === r, `prints ${r}: ${b.all}`);
finish();
