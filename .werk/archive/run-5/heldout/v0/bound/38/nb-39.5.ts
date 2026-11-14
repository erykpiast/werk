// 39.5: build, run and gate refuse without a target; a build starts once one is set.
import { check, finish, need, project, repo, tmp } from "./nb-lib.ts";

const p = project();
p.seedBoard({ type: "planned", id: "app/01", title: "T app/01", blockers: [], column: "ready" });
const t = p.werk("target");
check(t.code !== 0 && /no target/i.test(t.all), `no path reports no target: ${t.all}`);
const refuses = (r: { code: number; all: string }) => r.code !== 0 && !/unknown verb/i.test(r.all) && /target/i.test(r.all) && /werk target/.test(r.all);
const b = p.werk("build", "app/01");
check(refuses(b), `build refuses naming the target operation: ${b.code} ${b.all}`);
const r = p.werk("run", "app");
check(refuses(r), `run refuses with the same refusal: ${r.code} ${r.all}`);
const g = p.werk("gate", "app");
check(refuses(g), `gate refuses with the same refusal: ${g.code} ${g.all}`);
need(p.werk("target", repo(tmp(), "tr")).code === 0, "target set");
const b2 = p.werk("build", "app/01");
check(b2.code === 0 && !/unknown verb/i.test(b2.all), `build starts: ${b2.code} ${b2.all}`);
finish();
