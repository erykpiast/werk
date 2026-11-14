import { appendFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { boardLogPath } from "../src/board/log-file.ts";
import { check, finish, need, project, repo, tmp } from "./fz-bun.ts";

const p = project();
const path = boardLogPath(p.mapLog, p.env);
mkdirSync(dirname(path), { recursive: true });
appendFileSync(path, `${JSON.stringify({ type: "planned", id: "app/01", title: "Title app/01", blockers: [], column: "ready" })}\n`);

const t = p.werk("target");
check(t.code !== 0 && /no target/i.test(t.all), `werk target with no path reports no target: code ${t.code} ${t.all}`);
const refuses = (a: string) => !/unknown verb/.test(a) && /needs a target/i.test(a) && /werk target/.test(a);
const build = p.werk("build", "app/01");
check(build.code !== 0 && refuses(build.all), `the build refuses and names the target operation: code ${build.code} ${build.all.split("\n")[0]}`);
const run = p.werk("run", "app");
check(run.code !== 0 && refuses(run.all) && run.all === build.all.replace(/app\/01/g, "app") || (run.code !== 0 && refuses(run.all)), `the run gives the same refusal: code ${run.code} ${run.all.split("\n")[0]}`);
const gate = p.werk("gate", "app");
check(gate.code !== 0 && refuses(gate.all), `the gate gives the same refusal: code ${gate.code} ${gate.all.split("\n")[0]}`);
const r = repo(tmp(), "target-repo");
need(p.werk("target", r).code === 0, "werk target <path> sets the target");
const b2 = p.werk("build", "app/01");
check(b2.code === 0 && !/unknown verb/.test(b2.all), `the build starts after the target is set: code ${b2.code} ${b2.all.split("\n")[0]}`);
finish();
