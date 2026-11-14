// 39.5: a build, a run and a gate refuse without a target until one is set.
import { check, finish, need, project, repo, seedPlanned, tmp } from "./hf-lib.ts";

const p = project();
await seedPlanned(p);
const t = p.werk("target");
check(t.code !== 0 && /no target/i.test(t.all), `werk target with no path reports no target: ${t.all}`);
const refuses = (a: { code: number; all: string }) => a.code !== 0 && !/unknown verb/i.test(a.all) && /target/i.test(a.all) && /werk target/.test(a.all);
const b = p.werk("build", "app/01");
check(refuses(b), `the build refuses and names the target operation: code ${b.code} ${b.all.split("\n")[0]}`);
const r = p.werk("run", "app");
check(refuses(r), `the run refuses with the same refusal: code ${r.code} ${r.all.split("\n")[0]}`);
const g = p.werk("gate", "app");
check(refuses(g), `the gate refuses with the same refusal: code ${g.code} ${g.all.split("\n")[0]}`);
need(p.werk("target", repo(tmp(), "target-repo")).code === 0, "werk target sets the path of a git repository with a main branch");
const b2 = p.werk("build", "app/01");
check(b2.code === 0 && !/unknown verb/i.test(b2.all), `the build starts after the target is set: code ${b2.code} ${b2.all.split("\n")[0]}`);
finish();
