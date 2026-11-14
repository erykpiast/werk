// ui-board/03 step 03.3: a plan with the run flag is refused while an ancestor has a run in progress.
import { assert, check, project } from "./lib";
import { scriptWithBuilders, setTarget } from "./plan-run-lib";

check("03.3", async () => {
  const p = project();
  try {
    setTarget(p);
    const add = p.run("add", "platform", "--title", "Platform", "--why", "w", "--parent", "what", "--who", "me");
    assert(add.code === 0, `add: ${add.err}`);
    assert(p.run("accept", "platform", "--actor", "you").code === 0, "accept platform");
    const mv = p.run("move", "app", "--parent", "platform");
    assert(mv.code === 0, `move app under platform: ${mv.err}${mv.out}`);
    p.append({ type: "run_started", run: "r-top", subtree: "platform", pid: process.pid, stamp: { commit: "abc" } });
    p.play(scriptWithBuilders("app"));
    const before = p.events().length;
    const plain = p.run("plan", "app");
    const r = p.run("plan", "app", "--run");
    assert(r.code !== 0, `refused, exit ${r.code}`);
    assert(r.err.includes("r-top"), `message names the run: ${r.err}`);
    assert(r.err === plain.err, `same message as a plain plan: ${r.err} vs ${plain.err}`);
    assert(p.events().length === before, "no new board line");
    assert(!p.events().some((e) => e.type === "plan_started"), "no plan start");
  } finally {
    p.done();
  }
});
