// ui-board/01 step 01.6: check with no spec skips the stories check.
import { assert, check, project, ticketFolder, ticketText } from "./cli-lib";

check("01.6", async () => {
  const p = project();
  try {
    const folder = ticketFolder(p, "werk", { "01-thing.md": ticketText("werk"), "02-other.md": ticketText("werk") });
    const r = p.run("ticket", "check", folder);
    assert(r.code === 0, `exit ${r.code}: ${r.err}${r.out}`);
    assert(/stories check skipped/.test(r.out), `count line: ${r.out}`);
  } finally {
    p.done();
  }
});
