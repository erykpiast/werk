// ui-board/01 step 01.3: restore by a number alone.
import { archive, assert, check, lines, plan, project } from "./cli-lib";

check("01.3", async () => {
  const p = project();
  try {
    plan(p, "werk/04", "W four");
    plan(p, "app/07", "A seven");
    archive(p, "werk/04");
    archive(p, "app/07");
    const r = p.run("ticket", "restore", "4", "--reason", "needed again");
    assert(r.code === 0, `restore: ${r.err}${r.out}`);
    const l = lines(r.out);
    assert(l.length === 1 && l[0] === "werk/04 is in ready", `output: ${JSON.stringify(r.out)}`);
  } finally {
    p.done();
  }
});
