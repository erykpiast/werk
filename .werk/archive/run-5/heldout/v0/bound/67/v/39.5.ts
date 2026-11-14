import { done, ok, planned, project, repo, seedBoard, werk } from "./lib-g5.ts";
const p = project();
seedBoard(p, [planned("app/01")]);
let r = werk(p, ["target"]);
ok(r.code !== 0 && /no target/.test(r.all), "werk reports no target: " + r.code + " " + r.all);
// The build, the run and the gate refuse alike without a target and name the target operation.
for (const args of [["build", "app/01"], ["run", "app"], ["gate", "app"]]) {
	const x = werk(p, args);
	ok(x.code !== 0 && /needs a target|no target/.test(x.all) && /werk target/.test(x.all), `werk ${args.join(" ")} refuses and names the target operation: ${x.code} ${x.all}`);
}
ok(werk(p, ["target", repo()]).code === 0, "setup: target set");
const b = werk(p, ["build", "app/01"]);
ok(!/no target|needs a target|unknown verb|usage/i.test(b.all), "the build starts once a target exists: " + b.code + " " + b.all);
done();
