// ui-board/10 step 10.5: a pass that an archive stopped stays marked as stopped, counts no retry and is not the ticket's last failure.
import { readFileSync } from "node:fs";
import { foldBoard } from "../server/board/fold";
import { loadBoardEventTypes } from "../server/board/load-events";
import { lastFailure } from "../server/pipeline/cap-counter";
import { assert, built, check, edit, many, reply, judged, verdict, ticketText, until } from "./pass-lib";
import { startServer } from "./lib";

check("10.5", async () => {
  await loadBoardEventTypes();
  const b = built({
    makefile: "test:\n\t@test -f ok.txt || (echo NOT_OK_YET; exit 1)\n",
    tickets: [ticketText("test")],
  });
  let server: Awaited<ReturnType<typeof startServer>> | undefined;
  try {
    b.play({
      roles: {
        // Pass 1 writes nothing, so the check is red on the code. Pass 2 runs until the archive stops it.
        builder: { replies: [reply(), [{ sleep: 60000 }], reply(edit("ok.txt", "y\n"))] },
        grader: { replies: many(judged({ verdicts: [verdict("c1", 4), verdict("scope", 5)] })) },
        reviewer: { replies: many(judged({ findings: [] })) },
      },
    });
    const proc = b.spawnWith({}, "build", "app/1", "--cap", "5");
    await until("pass 1 red and the second session", () => {
      const text = readFileSync(b.boardLog, "utf8");
      return b.passes().length === 1 && text.split('"session_started"').length > 2;
    });
    const detailOf = async (url: string) => (await (await fetch(`${url}/api/ticket/${encodeURIComponent("app/1")}`)).json()) as any;
    server = await startServer(b);
    const before = await detailOf(server.url);
    assert(before.retries?.spent === 1, `one retry spent before the archive: ${JSON.stringify(before.retries)}`);

    const a = b.run("ticket", "archive", "app/1", "--reason", "stop");
    assert(a.code === 0, `archive exit ${a.code}: ${a.err}`);
    await proc.exited;

    const passes = b.passes();
    assert(passes.length === 2, `two passes recorded: ${JSON.stringify(passes)}`);
    assert(passes[1].result === "stopped" && passes[1].stoppedBy === "archive", `pass 2 is marked stopped by the archive: ${JSON.stringify(passes[1])}`);
    const after = await detailOf(server.url);
    assert(after.retries?.spent === 1, `the retry count is unchanged: ${JSON.stringify(after.retries)}`);
    const log = foldBoard(readFileSync(b.boardLog, "utf8")).board.passLog ?? [];
    assert(log[1]?.stoppedBy === "archive", `the pass log keeps the stopped mark: ${JSON.stringify(log)}`);
    const last = lastFailure(log);
    assert(last !== undefined && last.result === "red" && last === log[0], `the last failure is the earlier red pass: ${JSON.stringify(last)}`);
  } finally {
    await server?.stop();
    b.done();
  }
});
