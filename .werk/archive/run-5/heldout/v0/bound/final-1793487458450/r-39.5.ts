import { build, buildProject, done, folded, git, ok, planned, project, seedBoard, targetRepo as repo, werk } from "./r-lib.ts";
const p = project();
seedBoard(p, [planned("app/01")]);
let r = werk(p, ["target"]);
ok(r.code !== 0 && /no target/.test(r.all), "werk reports no target: " + r.all);
// The build, the run and the gate are the operations of the pipeline tickets: build, run, gate.
const refusal = (args: string[]) => {
	const x = werk(p, args);
	return { ok: x.code !== 0 && /needs a target|no target/.test(x.all) && /werk target/.test(x.all), x };
};
for (const args of [["build", "app/01"], ["run", "app"], ["gate", "app"]]) {
	const f = refusal(args);
	ok(f.ok, `werk ${args.join(" ")} refuses and names the target operation: ${f.x.code} ${f.x.all}`);
}
const r0 = repo();
ok(werk(p, ["target", r0]).code === 0, "setup: target set");
const b = werk(p, ["build", "app/01"]);
ok(!/no target/.test(b.all) && !/unknown verb/.test(b.all), "the build starts once a target exists: " + b.code + " " + b.all);
done();
