// ui-board/01 step 01.4: restore by a number that fits two tickets, or none.
import { archive, assert, check, plan, project } from "./cli-lib";

check("01.4", async () => {
  const p = project();
  try {
    plan(p, "werk/04", "W four");
    plan(p, "app/04", "A four");
    archive(p, "werk/04");
    archive(p, "app/04");
    const before = p.events().length;
    let r = p.run("ticket", "restore", "4", "--reason", "needed again");
    const text = r.out + r.err;
    assert(r.code !== 0, `exit code ${r.code}`);
    assert(/more than one archived ticket/.test(text), `message: ${text}`);
    assert(p.events().length === before, "log grew on ambiguous restore");
    const list = p.run("ticket", "list").out;
    assert(/werk\/04 .*archived/.test(list) && /app\/04 .*archived/.test(list), `both archived: ${list}`);
    r = p.run("ticket", "restore", "9", "--reason", "needed again");
    const t2 = r.out + r.err;
    assert(r.code !== 0, `exit code ${r.code}`);
    assert(/no archived ticket ends in/.test(t2), `message: ${t2}`);
    assert(p.events().length === before, "log grew on missing restore");
  } finally {
    p.done();
  }
});
