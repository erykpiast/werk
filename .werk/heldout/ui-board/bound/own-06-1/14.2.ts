// ui-board/14 step 14.2: the held-out and visual judge steps of a pass carry that pass's number.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { assert, built, check, edit, reply, judged, verdict, ticketText } from "./pass-lib";

check("14.2", async () => {
  const b = built({
    makefile: "test:\n\t@test -f ok.txt\n\ne2e:\n\t@test -f ok2.txt\n",
    files: { "package.json": '{"name":"t","private":true}\n' },
    tickets: [ticketText("test", "app")],
  });
  try {
    const lines = ["c1", "card:app", "card:what", "scope"];
    const green = judged({ verdicts: lines.map((l) => verdict(l, 4)) });
    const none = judged({ findings: [] });
    b.play({
      roles: {
        "step-author": {
          replies: [judged({ steps: [{ text: "Given a thing\nWhen the person looks\nThen the thing shows", cards: ["app"] }] })],
        },
        binder: {
          replies: [
            [
              edit("held-out/s1.e2e.ts", "// bound\n"),
              { event: { type: "result", total_cost_usd: 0.1, usage: { input_tokens: 1, output_tokens: 1 }, result: JSON.stringify({ steps: [{ step: "s1", status: "bound" }] }) } },
            ],
          ],
        },
        builder: { replies: [reply(edit("ok.txt", "y\n")), reply(edit("ok2.txt", "y\n"))] },
        grader: { replies: [green, green, green] },
        reviewer: { replies: [none, none, none] },
      },
    });
    const r = b.runWith({}, "build", "app/1");
    const passes = b.passes();
    assert(r.code === 0, `build exit ${r.code}: ${r.out} ${r.err}\npasses ${JSON.stringify(passes)}`);
    assert(passes.length === 2, `two passes: ${JSON.stringify(passes)}`);
    const log = readFileSync(join(b.dir, ".werk", "pipeline.jsonl"), "utf8")
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l) as Record<string, any>);
    const started = log.filter((e) => e.type === "step_started");
    const summary = JSON.stringify(started.map((e) => [e.step, e.pass]));
    const held = started.filter((e) => e.step === "check e2e");
    assert(held.some((e) => e.pass === 1), `a held-out step started in pass 1: ${summary}`);
    const visual = started.filter((e) => /visual/i.test(e.step));
    assert(visual.some((e) => e.pass === 2), `a visual judge step started in pass 2: ${summary}`);
    const other = started.filter((e) => e.pass !== undefined && e.pass !== 1 && e.pass !== 2);
    assert(other.length === 0, `no other pass number: ${summary}`);
  } finally {
    b.done();
  }
});
