import { plan, project } from "./u-lib35.ts";
import { check, finish, need, repo, tmp } from "./u-lib.ts";
const p = project();
plan(p);
const t = p.werk("target");
check(t.code !== 0 && /no target/i.test(t.all), `werk target with no path reports no target: ${t.code} ${t.all}`);
const refusal = (name: string, r: { code: number; all: string }) =>
	check(r.code !== 0 && !/unknown verb|unknown command/i.test(r.all) && /needs a target|no target/i.test(r.all) && /werk target/.test(r.all), `${name} refuses, names the target operation: code ${r.code}: ${r.all.split("\n")[0]}`);
refusal("build", p.werk("build", "app/01"));
refusal("run", p.werk("run", "app"));
refusal("gate", p.werk("gate", "app"));
const dir = repo(tmp(), "target-repo");
need(p.werk("target", dir).code === 0, "werk target <repo> sets the target");
const b = p.werk("build", "app/01");
check(b.code === 0 && !/unknown verb|unknown command/i.test(b.all) && !/needs a target/i.test(b.all), `build starts after the target is set: code ${b.code}: ${b.all.split("\n")[0]}`);
finish();
