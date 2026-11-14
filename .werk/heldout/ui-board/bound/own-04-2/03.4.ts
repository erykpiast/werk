// ui-board/03 step 03.4: a plan without the run flag does not start the merge loop.
import { assert, check, project } from "./lib";
import { scriptWithBuilders, setTarget } from "./plan-run-lib";

check("03.4", async () => {
  const p = project();
  try {
    setTarget(p);
    p.play(scriptWithBuilders("app"));
    const r = p.run("plan", "app");
    assert(r.code === 0, `plan exit ${r.code}: ${r.err}`);
    const ev = p.events();
    assert(ev.some((e) => e.type === "plan_ended" && e.how === "ok"), "plan ended ok");
    assert(!ev.some((e) => e.type === "run_started"), "no run start");
    const planned = ev.filter((e) => e.type === "ticket_planned");
    assert(planned.length === 2, `two tickets planned: ${planned.length}`);
    assert(!ev.some((e) => e.type === "ticket_moved" || e.type === "ticket_started"), "tickets did not move");
  } finally {
    p.done();
  }
});
