// 39.5: a build, a run and a gate refuse without a target until one is set.
import { planned, project, repo, tmp } from "./v5-lib.ts";
import { check, finish, need } from "./v5-pipe.ts";

const p = project();
p.must("add", "demo-card", "--title", "Demo card", "--parent", "what");
p.must("accept", "demo-card", "--actor", "you");
p.board(planned("demo/01", "First"));

const names = (s: string) =>
	!/unknown verb/.test(s) && /target/i.test(s) && /werk target/.test(s);

const t = p.werk("target");
check(
	t.code !== 0 && /no target/i.test(t.out),
	`werk target with no path reports that the project has no target: ${t.out}`,
);

const build = p.werk("build", "demo/01");
check(
	build.code !== 0 && names(build.out),
	`the build refuses and names the target operation: code ${build.code}: ${build.out.split("\n")[0]}`,
);
const run = p.werk("run", "demo");
check(
	run.code !== 0 && names(run.out),
	`the run refuses with the same refusal: code ${run.code}: ${run.out.split("\n")[0]}`,
);
const gate = p.werk("gate", "demo");
check(
	gate.code !== 0 && names(gate.out),
	`the gate refuses with the same refusal: code ${gate.code}: ${gate.out.split("\n")[0]}`,
);

const target = repo(tmp("werk-v5t-"), "target");
need(
	p.werk("target", target).code === 0,
	"werk target takes the path of a git repository that has a main branch",
);
const after = p.werk("build", "demo/01");
check(
	after.code === 0 && !/unknown verb|needs a target|no target/i.test(after.out),
	`the build starts once the target is set: code ${after.code}: ${after.out.split("\n")[0]}`,
);
finish();
