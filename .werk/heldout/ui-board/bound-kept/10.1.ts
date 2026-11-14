// ui-board/10 step 10.1: a lint check that fails on every pass names itself as the gate, and the failure class is the cause.
import { assert, built, check, edit, many, reply, judged, verdict, ticketText } from "./pass-lib";

check("10.1", async () => {
  const b = built({
    // The lint check fails on any TODO in src; the base has none, so the check is green on the main line.
    makefile: "lint:\n\t@mkdir -p src; ! grep -rn TODO src || (echo 'lint: TODO found'; exit 1)\n",
    tickets: [ticketText("lint")],
  });
  try {
    const bad = reply(edit("src/a.js", "// TODO fix\nexport const a = 1;\n"));
    b.play({
      roles: {
        builder: { replies: many(bad) },
        grader: { replies: many(judged({ verdicts: [verdict("c1", 4), verdict("scope", 5)] })) },
        reviewer: { replies: many(judged({ findings: [] })) },
      },
    });
    const r = b.runWith({}, "build", "app/1", "--cap", "2");
    assert(r.code === 1, `build exit ${r.code}: ${r.out} ${r.err}`);
    const red = b.passes();
    assert(red.length === 2, `two passes recorded, got ${red.length}: ${JSON.stringify(red)}`);
    for (const pass of red) {
      assert(pass.result === "red", `pass is red: ${JSON.stringify(pass)}`);
      assert(pass.gate?.kind === "check", `gate kind check: ${JSON.stringify(pass.gate)}`);
      assert(pass.gate?.name === "lint", `gate names lint: ${JSON.stringify(pass.gate)}`);
      assert(pass.class === "code", `cause is the failure class code: ${pass.class}`);
    }
  } finally {
    b.done();
  }
});
