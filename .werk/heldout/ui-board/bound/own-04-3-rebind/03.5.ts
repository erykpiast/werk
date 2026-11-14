// ui-board/03 step 03.5: the plan help names --run; an unknown flag is refused.
import { assert, check, project } from "./lib";

check("03.5", async () => {
  const p = project();
  try {
    const help = p.run("help");
    const lines = help.out.split("\n");
    const at = lines.findIndex((l) => l.startsWith("werk plan "));
    const line = at < 0 ? "" : `${lines[at]}\n${lines[at + 1]}`;
    assert(line.includes("--run"), `plan help line names --run: ${line}`);
    const before = p.events().length;
    const r = p.run("plan", "app", "--run-forever");
    assert(r.code !== 0, "refused");
    assert(/unknown/i.test(r.err + r.out), `unknown flag message: ${r.err}${r.out}`);
    assert(p.events().length === before, "no new board line");
    assert(!p.events().some((e) => e.type === "plan_started"), "no plan");
  } finally {
    p.done();
  }
});
