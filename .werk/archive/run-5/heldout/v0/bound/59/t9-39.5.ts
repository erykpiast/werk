import { done, ok, project, werk } from "./t9-lib.ts";
import { planned, repo, seedBoard } from "./t9-f-lib.ts";
const p = project();
seedBoard(p, [planned("app/01")]);
let r = werk(p, ["target"]);
ok(r.code !== 0 && /no target/i.test(r.all), `werk reports no target: ${r.all}`);
// The build, the run and the gate are operations of the pipeline tickets.
const refusal = (args: string[]) => {
	const x = werk(p, args);
	ok(x.code !== 0 && /target/i.test(x.all) && /werk target/.test(x.all) && !/unknown verb|unknown/i.test(x.all), `werk ${args.join(" ")} refuses and names the target operation: ${x.code} ${x.all}`);
};
refusal(["build", "app/01"]);
refusal(["run", "app"]);
refusal(["gate", "app"]);
ok(werk(p, ["target", repo("main")]).code === 0, "setup: target set");
const b = werk(p, ["build", "app/01"]);
ok(!/unknown/i.test(b.all) && !/no target|needs a target/i.test(b.all), `the build starts once a target exists: ${b.code} ${b.all.slice(0, 300)}`);
done();
