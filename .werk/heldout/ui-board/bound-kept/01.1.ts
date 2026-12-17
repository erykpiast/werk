// ui-board/01 step 01.1: ticket list with and without a run flag.
import { archive, assert, check, moveTo, plan, project, run } from "./cli-lib";

check("01.1", async () => {
  const p = project();
  try {
    run(p, "werk");
    run(p, "app");
    plan(p, "werk/1", "W one");
    plan(p, "app/1", "A one");
    plan(p, "werk/2", "W two");
    plan(p, "werk/3", "W three");
    plan(p, "app/2", "A two");
    plan(p, "werk/4", "W four");
    plan(p, "werk/5", "W five");
    moveTo(p, "werk/2", "blocked");
    moveTo(p, "werk/3", "building", "");
    moveTo(p, "app/2", "blocked");
    archive(p, "werk/4");
    const ids = (out: string) => out.split("\n").filter(Boolean).map((l) => l.split(/\s+/)[0]);
    const r = p.run("ticket", "list", "--run", "werk");
    assert(r.code === 0, `exit ${r.code}: ${r.err}${r.out}`);
    const got = ids(r.out);
    assert(JSON.stringify(got) === JSON.stringify(["werk/2", "werk/1", "werk/5", "werk/3", "werk/4"]), `run list order: ${got}\n${r.out}`);
    assert(r.out.split("\n").filter(Boolean).at(-1)?.includes("archived"), "archived last");
    const all = p.run("ticket", "list");
    assert(all.code === 0, `exit ${all.code}`);
    const g = ids(all.out);
    assert(JSON.stringify(g) === JSON.stringify(["werk/2", "app/2", "werk/1", "app/1", "werk/5", "werk/3", "werk/4"]), `full list order: ${g}\n${all.out}`);
  } finally {
    p.done();
  }
});
