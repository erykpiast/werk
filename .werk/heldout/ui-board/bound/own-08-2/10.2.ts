// ui-board/10 step 10.2: a red grade names the grader and the card id of the failed line; a blocking review finding names the review area and severity.
import { assert, built, check, edit, many, reply, judged, verdict, ticketText, launches } from "./pass-lib";

check("10.2", async () => {
  const b = built({
    makefile: "test:\n\t@test -f ok.txt || (echo NOT_OK_YET; exit 1)\n",
    tickets: [ticketText("test", "app")],
  });
  try {
    const good = reply(edit("ok.txt", "yes\n"));
    // The grader lines are read from the first grader prompt, so every line gets a verdict.
    const lines = ["c1", "card:app", "card:what", "scope"];
    const all = (fail?: string) =>
      judged({
        verdicts: lines.map((l) =>
          l === fail ? verdict(l, 2, `the ${l} line fails`) : verdict(l, 4),
        ),
      });
    const finding = {
      area: "safety",
      severity: "HIGH",
      file: "ok.txt",
      line: 1,
      impact: "the file leaks",
      fix: "close it",
    };
    b.play({
      roles: {
        builder: { replies: many(good) },
        grader: { replies: [all("card:app"), all(), all(), all()] },
        reviewer: { replies: [judged({ findings: [finding] }), judged({ findings: [] }), judged({ findings: [] })] },
      },
    });
    const r = b.runWith({}, "build", "app/1");
    const prompt = launches(b).find((l) => l.type === "message" && l.role === "grader");
    const passes = b.passes();
    assert(r.code === 0, `build exit ${r.code}: ${r.out} ${r.err}\npasses ${JSON.stringify(passes)}\ngrader prompt ${prompt?.text}`);
    assert(passes.length === 3, `three passes: ${JSON.stringify(passes)}`);
    const [first, second, third] = passes;
    assert(first.result === "red", `pass 1 red: ${JSON.stringify(first)}`);
    assert(first.gate?.kind === "grader", `pass 1 gate grader: ${JSON.stringify(first.gate)}`);
    assert(first.gate?.card === "app", `pass 1 names the card id app: ${JSON.stringify(first.gate)}`);
    assert(second.result === "red", `pass 2 red: ${JSON.stringify(second)}`);
    assert(second.gate?.kind === "review", `pass 2 gate review: ${JSON.stringify(second.gate)}`);
    assert(second.gate?.area === "safety", `pass 2 area safety: ${JSON.stringify(second.gate)}`);
    assert(second.gate?.severity === "HIGH", `pass 2 severity HIGH: ${JSON.stringify(second.gate)}`);
    assert(third.result === "green", `pass 3 green: ${JSON.stringify(third)}`);
  } finally {
    b.done();
  }
});
