// ui-board/01 step 01.5: place takes only a subtree id.
import { assert, check, lines, project, SPEC, ticketFolder, ticketText } from "./cli-lib";

check("01.5", async () => {
  const p = project();
  try {
    ticketFolder(p, "werk", { "01-thing.md": ticketText("werk"), "02-other.md": ticketText("werk") }, SPEC);
    let r = p.run("ticket", "place", "werk");
    assert(r.code === 0, `place: ${r.code} ${r.err}${r.out}`);
    let list = lines(p.run("ticket", "list").out);
    assert(list.length === 2 && list.every((l) => /^werk\/[12]\s+ready\s/.test(l)), `list: ${list.join("|")}`);
    r = p.run("ticket", "move", "werk/1", "blocked", "--reason", "waits");
    assert(r.code === 0, `move: ${r.err}`);
    r = p.run("ticket", "place", "werk");
    assert(r.code === 0, `place again: ${r.code} ${r.err}${r.out}`);
    assert(/replanned werk\/1 in blocked/.test(r.out) && /replanned werk\/2 in ready/.test(r.out), `report: ${r.out}`);
    list = lines(p.run("ticket", "list").out);
    assert(list.some((l) => /^werk\/1\s+blocked/.test(l)) && list.some((l) => /^werk\/2\s+ready/.test(l)), `columns kept: ${list.join("|")}`);
    const before = p.events().length;
    const listBefore = p.run("ticket", "list").out;
    r = p.run("ticket", "place", "nosuch");
    assert(r.code !== 0, `exit ${r.code}`);
    assert(/no folder/.test(r.err + r.out), `message: ${r.err}${r.out}`);
    assert(p.events().length === before && p.run("ticket", "list").out === listBefore, "board changed");
  } finally {
    p.done();
  }
});
