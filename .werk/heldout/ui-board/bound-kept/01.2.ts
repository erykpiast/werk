// ui-board/01 step 01.2: each write prints one line with the column after the change.
import { assert, check, lines, plan, project } from "./cli-lib";

check("01.2", async () => {
  const p = project();
  try {
    plan(p, "werk/04", "W four");
    const one = (out: string, want: string, what: string) => {
      const l = lines(out);
      assert(l.length === 1 && l[0] === want, `${what}: ${JSON.stringify(out)}`);
    };
    let r = p.run("ticket", "move", "werk/04", "blocked", "--reason", "waits on API");
    assert(r.code === 0, `move: ${r.err}${r.out}`);
    one(r.out, "werk/04 is in blocked", "move");
    r = p.run("ticket", "archive", "werk/04", "--reason", "spec dropped it");
    assert(r.code === 0, `archive: ${r.err}${r.out}`);
    one(r.out, "werk/04 archived from blocked", "archive");
    r = p.run("ticket", "restore", "werk/04", "--reason", "needed again");
    assert(r.code === 0, `restore: ${r.err}${r.out}`);
    one(r.out, "werk/04 is in blocked", "restore");
    r = p.run("ticket", "list");
    const row = lines(r.out).find((l) => l.startsWith("werk/04"));
    assert(row !== undefined && /\sblocked\s/.test(row) && !row.includes("archived"), `list row: ${r.out}`);
  } finally {
    p.done();
  }
});
