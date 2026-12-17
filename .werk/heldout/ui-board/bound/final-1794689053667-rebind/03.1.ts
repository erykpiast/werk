// ui-board/03 step 03.1: a plan with the run flag ends ok, then runs the merge loop.
import { assert, check, project } from "./lib";
import { scriptWithBuilders, setTarget } from "./plan-run-lib";

check("03.1", async () => {
  const p = project();
  try {
    setTarget(p);
    p.play(scriptWithBuilders("app"));
    const r = p.run("plan", "app", "--run", "--cap", "1");
    const ev = p.events();
    const types = ev.map((e) => e.type);
    const end = ev.find((e) => e.type === "plan_ended");
    assert(end && end.how === "ok", `plan ends ok: ${JSON.stringify(end)} ${r.err}`);
    const start = ev.find((e) => e.type === "plan_started");
    const run = ev.find((e) => e.type === "run_started");
    assert(run, `a run start exists: ${types} ${r.err}`);
    assert(types.indexOf("run_started") > types.indexOf("plan_ended"), "run start follows plan end");
    assert(types.indexOf("run_started") === types.indexOf("plan_ended") + 1 || types.slice(types.indexOf("plan_ended") + 1, types.indexOf("run_started")).every((t) => t === "ticket_planned"), `run start follows the plan end directly: ${types}`);
    assert(run.plan === start?.plan, `run start names the plan id ${start?.plan}, got ${run.plan}`);
  } finally {
    p.done();
  }
});
