// ui-board/14 step 14.1: a two-pass build names its pass number on every step it starts.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { assert, built, check, edit, many, reply, judged, verdict, ticketText } from "./pass-lib";

check("14.1", async () => {
  const b = built({
    makefile: "test:\n\t@test -f ok.txt || (echo NOT_OK_YET; exit 1)\n",
    tickets: [ticketText("test", "app")],
  });
  try {
    const good = reply(edit("ok.txt", "yes\n"));
    const lines = ["c1", "card:app", "card:what", "scope"];
    const all = (fail?: string) =>
      judged({ verdicts: lines.map((l) => (l === fail ? verdict(l, 2, `the ${l} line fails`) : verdict(l, 4))) });
    b.play({
      roles: {
        builder: { replies: many(good) },
        grader: { replies: [all("card:app"), all(), all(), all()] },
        reviewer: { replies: many(judged({ findings: [] })) },
      },
    });
    const r = b.runWith({}, "build", "app/1");
    const passes = b.passes();
    assert(r.code === 0, `build exit ${r.code}: ${r.out} ${r.err}`);
    assert(passes.length === 2, `two passes: ${JSON.stringify(passes)}`);
    assert(passes[0].result === "red" && passes[1].result === "green", `red then green: ${JSON.stringify(passes)}`);
    const log = readFileSync(join(b.dir, ".werk", "pipeline.jsonl"), "utf8")
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l) as Record<string, any>);
    const started = log.filter((e) => e.type === "step_started");
    const summary = JSON.stringify(started.map((e) => [e.step, e.pass]));
    // The product starts a reviewer only on a candidate whose grade is green, so pass 1 (red on the grader) has no reviewer.
    for (const pass of [1, 2]) {
      for (const name of pass === 1 ? [/builder/, /^check test$/, /grader/] : [/builder/, /^check test$/, /grader/, /review/]) {
        const hit = started.filter((e) => name.test(e.step) && e.pass === pass);
        assert(hit.length >= 1, `a started event ${name} with pass ${pass}: ${summary}`);
      }
    }
    const bare = started.filter((e) => /builder|^check |grader|review/.test(e.step) && e.pass === undefined);
    assert(bare.length === 0, `no started event of those steps lacks a pass number: ${JSON.stringify(bare.map((e) => e.step))}`);
    const other = started.filter((e) => e.pass !== undefined && e.pass !== 1 && e.pass !== 2);
    assert(other.length === 0, `no other pass number: ${summary}`);
  } finally {
    b.done();
  }
});
