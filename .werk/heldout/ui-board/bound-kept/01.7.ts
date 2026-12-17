// ui-board/01 step 01.7: a failing ticket check names the file, check and field; a missing folder exits 2.
import { assert, check, project, ticketFolder, ticketText } from "./cli-lib";

check("01.7", async () => {
  const p = project();
  try {
    const bad = ticketText("werk").replace("- [ ] The thing works.\n", "");
    const folder = ticketFolder(p, "werk", { "01-thing.md": ticketText("werk"), "02-other.md": bad });
    let r = p.run("ticket", "check", folder);
    assert(r.code === 1, `exit ${r.code}: ${r.err}${r.out}`);
    assert(/^02-other\.md: [^:]+: [^:]+: .+$/m.test(r.out), `failure line: ${r.out}`);
    assert(/^02-other\.md: criteria: Acceptance criteria: /m.test(r.out), `criteria line: ${r.out}`);
    r = p.run("ticket", "check", `${folder}-does-not-exist`);
    assert(r.code === 2, `missing folder exit ${r.code}`);
  } finally {
    p.done();
  }
});
