// ui-board/03 step 03.2: a plan with the run flag that stops on an open card starts no run.
import { assert, check, project } from "./lib";
import { scriptWithBuilders, setTarget } from "./plan-run-lib";

check("03.2", async () => {
  const p = project();
  try {
    setTarget(p);
    const add = p.run("add", "app-open", "--title", "Still open", "--why", "w", "--parent", "app", "--status", "open", "--who", "you");
    assert(add.code === 0, `add: ${add.err}`);
    assert(p.run("accept", "app-open", "--actor", "you").code === 0, "accept");
    p.play(scriptWithBuilders("app"));
    const plain = p.run("plan", "app");
    const r = p.run("plan", "app", "--run");
    assert(plain.code === 2, `plain plan exit 2, got ${plain.code}`);
    assert(r.code === plain.code, `exit code ${r.code} equals the stopped plan's ${plain.code}`);
    const ev = p.events();
    const ended = ev.filter((e) => e.type === "plan_ended");
    assert(ended.length === 2 && ended.every((e) => e.how === "stopped"), `plans stopped: ${JSON.stringify(ended)}`);
    assert(String(ended[1]?.reason).includes("app-open"), `names the open card: ${ended[1]?.reason}`);
    assert(!ev.some((e) => e.type === "run_started"), "no run start");
  } finally {
    p.done();
  }
});
