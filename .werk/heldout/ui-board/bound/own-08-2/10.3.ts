// ui-board/10 step 10.3: a merge conflict names the merge loop as the gate with the conflict class; a silent pass names the silent gate and has no cause.
import { assert, built, check, many, reply, run, judged, verdict, ticketText, until } from "./pass-lib";

const roles = (builder: object[][]) => ({
  roles: {
    builder: { replies: builder },
    grader: { replies: many(judged({ verdicts: [verdict("c1", 4), verdict("scope", 5), verdict("card:app", 4), verdict("card:what", 4)] })) },
    reviewer: { replies: many(judged({ findings: [] })) },
  },
});
// Writes the name of the ticket's own branch into shared.txt, so two tickets change the same line differently.
const writes = run('git branch --show-current > shared.txt');

check("10.3", async () => {
  // Part 1: two tickets build at the same time on the same line of a file. The first merges onto the main
  // line while the second still builds; the second ticket's pass then conflicts with the merged work.
  const b = built({
    makefile: "test:\n\t@test -s shared.txt\n",
    files: { "shared.txt": "base\n" },
    tickets: [ticketText("test"), ticketText("test")],
  });
  try {
    // Builder launches are taken in order: the first launch is the fast ticket's, the second is slow.
    b.play(roles([reply(writes), reply({ sleep: 5000 }, writes), reply(writes), reply(writes), reply(writes)]));
    const r = b.runWith({ WERK_BUILD_PARALLEL: "2" }, "run", "app", "--cap", "3");
    const conflict = b.passes().filter((p) => p.result === "red" && p.class === "conflict");
    assert(conflict.length >= 1, `a conflict pass is recorded; run exit ${r.code}\n${r.out}\n${r.err}\n${JSON.stringify(b.passes())}`);
    assert(conflict[0].gate?.kind === "merge", `conflict gate is the merge loop: ${JSON.stringify(conflict[0])}`);
    assert(conflict[0].class === "conflict", "conflict cause");
  } finally {
    b.done();
  }

  // Part 2: the agent of a ticket ends a pass in silence.
  const s = built({
    makefile: "test:\n\t@test -f ok.txt\n",
    tickets: [ticketText("test")],
  });
  try {
    s.play(roles([[{ event: { type: "system", subtype: "init" } }, { sleep: 60000 }], reply({ edit: { path: "ok.txt", content: "y\n" } })]));
    const r = s.runWith({ WERK_SILENCE_MS: "1500" }, "build", "app/1");
    const first = s.passes()[0];
    assert(first !== undefined, `a pass is recorded; exit ${r.code}\n${r.out}\n${r.err}`);
    assert(first.result === "red", `silent pass is red: ${JSON.stringify(first)}`);
    assert(first.gate?.kind === "silent", `gate is silent: ${JSON.stringify(first)}`);
    assert(first.cause === undefined, `no cause on the record: ${JSON.stringify(first)}`);
  } finally {
    s.done();
  }
});
void until;
