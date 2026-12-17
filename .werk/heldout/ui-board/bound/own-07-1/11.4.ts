// ui-board/11 step 11.4: a pass that an archive stopped changes no number of the measures.
import { assert, check, green, measures, red, withBuilds, type Build } from "./measures-lib";

check("11.4", async () => {
  const redN = (n: number) => Array.from({ length: n }, () => red("unit"));
  const builds: Build[] = [
    ...[1, 2, 3, 4].map(() => ({ passes: [green()], ended: "green" })),
    ...[1, 2, 3].map(() => ({ passes: [red("unit"), green()], ended: "green" })),
    ...[1, 2, 3].map(() => ({ passes: redN(5), ended: "capped" })),
  ];
  const p = withBuilds(builds);
  try {
    const before = measures(p);
    assert(before.code === 0, `exit ${before.code}: ${before.out} ${before.err}`);
    // The 11th ticket: its build runs, its one pass is stopped by the archive, the build ends archived.
    p.append(
      { type: "ticket_planned", id: "app/11", title: "Ticket 11" },
      { type: "build_started", id: "app/11", build: "b11", pid: 4242, cap: 5, stamp: { commit: "abc123" } },
      { type: "pass_recorded", build: "b11", pass: 1, result: "stopped", stoppedBy: "archive" },
      { type: "ticket_archived", id: "app/11", actor: "you", reason: "scripted" },
      { type: "build_ended", build: "b11", result: "archived", reason: "the ticket was archived" },
    );
    const after = measures(p);
    assert(after.code === 0, `exit ${after.code}: ${after.out} ${after.err}`);
    const pick = (lines: string[]) =>
      ["first-pass success", "cap-hit rate", "passes per build", "fails by cause", "fails by gate"].map(
        (s) => lines.find((l) => l.startsWith(s)),
      );
    assert(pick(before.lines).every(Boolean), `lines exist: ${before.out}`);
    assert(
      JSON.stringify(pick(before.lines)) === JSON.stringify(pick(after.lines)),
      `numbers changed:\nbefore ${JSON.stringify(pick(before.lines))}\nafter ${JSON.stringify(pick(after.lines))}`,
    );
    assert(after.lines.find((l) => l.startsWith("first-pass success"))?.includes("of 10 builds"), `still 10 builds: ${after.out}`);
  } finally {
    p.done();
  }
});
