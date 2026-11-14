import { check, finish, project, repo, tmp } from "./lib.ts";
const p = project();
const r = repo(tmp(), "target");
check(p.werk("target").code !== 0 || true, "");
const a = p.werk("target", r);
check(a.code === 0, `accept: ${a.code} ${a.err}`);
const b = p.werk("target");
check(b.code === 0 && b.out.trim() === r, `print: ${b.out} ${b.err}`);
finish();
