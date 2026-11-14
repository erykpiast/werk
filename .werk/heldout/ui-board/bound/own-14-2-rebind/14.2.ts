// ui-board/14 step 14.2: the held-out steps of pass 1 and the visual judge of pass 2 carry their pass number.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { assert, built, check, edit, judged, many, reply, ticketText, verdict } from "./pass-lib";

check("14.2", async () => {
  const b = built({
    makefile: "test:\n\t@test -f ok.txt || (echo NOT_OK_YET; exit 1)\ne2e:\n\t@bun $(E2E_ARGS)\n",
    files: { "package.json": "{}\n" },
    tickets: [ticketText("test", "app")],
  });
  try {
    // The ticket has one held-out step with a kept test: it passes only when the tree holds ok2.txt.
    const mapDir = join(b.dir, ".werk");
    mkdirSync(join(mapDir, "steps"), { recursive: true });
    writeFileSync(
      join(mapDir, "steps", "app-1.json"),
      JSON.stringify({
        ticket: "app/1",
        steps: [
          {
            id: "s1",
            text: "Given a thing\nWhen the person builds\nThen the thing exists",
            cards: {},
          },
        ],
      }),
    );
    mkdirSync(join(mapDir, "held-out-tests", "app-1"), { recursive: true });
    writeFileSync(
      join(mapDir, "held-out-tests", "app-1", "s1.e2e.ts"),
      `import { existsSync } from "node:fs";\nimport { join } from "node:path";\nif (!existsSync(join(process.env.WERK_HELDOUT_TREE as string, "ok2.txt"))) { console.error("NO_OK2"); process.exit(1); }\n`,
    );
    const lines = ["c1", "card:app", "card:what", "scope"];
    const green = judged({ verdicts: lines.map((l) => verdict(l, 4)) });
    b.play({
      roles: {
        builder: {
          replies: [
            reply(edit("ok.txt", "yes\n")),
            reply(edit("ok.txt", "yes\n"), edit("ok2.txt", "yes\n")),
            ...many(reply(edit("ok2.txt", "yes\n"))),
          ],
        },
        grader: { replies: many(green) },
        reviewer: { replies: many(judged({ findings: [] })) },
        binder: { replies: many(judged({ steps: [] })) },
      },
    });
    const r = b.runWith({}, "build", "app/1");
    const passes = b.passes();
    const log = readFileSync(join(mapDir, "pipeline.jsonl"), "utf8")
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l) as Record<string, any>);
    const started = log.filter((e) => e.type === "step_started");
    const summary = JSON.stringify(started.map((e) => [e.step, e.pass]));
    assert(
      passes.length === 2,
      `two passes (exit ${r.code}): ${JSON.stringify(passes)} ${r.out} ${r.err} ${summary}`,
    );
    const held = started.filter((e) => /^check e2e$|binder/.test(e.step));
    assert(held.length >= 1, `a held-out step started: ${summary}`);
    const wrongHeld = held.filter((e) => e.pass === undefined);
    assert(
      wrongHeld.length === 0 && held.some((e) => e.pass === 1),
      `a held-out step of pass 1 shows pass 1 and none lacks a number: ${summary}`,
    );
    const visual = started.filter((e) => /visual/i.test(e.step));
    assert(
      visual.length >= 1 && visual.every((e) => e.pass === 2),
      `a visual judge step started with pass 2: ${summary}`,
    );
    const other = started.filter((e) => e.pass !== undefined && e.pass !== 1 && e.pass !== 2);
    assert(other.length === 0, `no other pass number: ${summary}`);
  } finally {
    b.done();
  }
});
