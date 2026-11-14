import { check, finish, planned, project, seedBoard, targetRepo } from "./t1-lib.ts";

const p = project();
seedBoard(p, [planned("app/01")]);
const t = p.werk("target");
check(t.code !== 0 && /no target/i.test(t.all), `werk target with no path reports no target: ${t.code} ${t.all}`);
const refusal = (a: string) => !/unknown verb|no such verb/i.test(a) && /no target|needs a target/i.test(a) && /werk target/.test(a);
const build = p.werk("build", "app/01");
check(build.code !== 0 && refusal(build.all), `build refuses and names the target operation: ${build.code} ${build.all.slice(0, 200)}`);
const run = p.werk("run", "app");
check(run.code !== 0 && refusal(run.all), `run gives the same refusal: ${run.code} ${run.all.slice(0, 200)}`);
const gate = p.werk("gate", "app");
check(gate.code !== 0 && refusal(gate.all), `gate gives the same refusal: ${gate.code} ${gate.all.slice(0, 200)}`);
const set = p.werk("target", targetRepo());
check(set.code === 0, `target accepts a git repository with main: ${set.all}`);
const b2 = p.werk("build", "app/01");
check(b2.code === 0 && !/unknown verb/i.test(b2.all), `build starts once a target is set: ${b2.code} ${b2.all.slice(0, 200)}`);
finish();
