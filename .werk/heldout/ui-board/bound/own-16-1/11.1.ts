// ui-board/11 step 11.1: the measures command prints the loop numbers after the present lines.
import { assert, check, green, measures, red, withBuilds, lineOf, type Build } from "./measures-lib";

check("11.1", async () => {
  const redN = (n: number) => Array.from({ length: n }, () => red("unit"));
  const builds: Build[] = [
    // first pass green in 4 builds (1 pass each)
    ...[1, 2, 3, 4].map(() => ({ passes: [green()], ended: "green" })),
    // 2 passes: red then green
    ...[1, 2, 3].map(() => ({ passes: [red("unit"), green()], ended: "green" })),
    // 5 passes, all red, capped
    ...[1, 2, 3].map(() => ({ passes: redN(5), ended: "capped" })),
  ];
  const p = withBuilds(builds);
  try {
    const r = measures(p);
    assert(r.code === 0, `exit ${r.code}: ${r.out} ${r.err}`);
    const first = lineOf(r.lines, "first-pass success");
    assert(first?.includes("40%"), `first-pass 40%: ${first}`);
    const cap = lineOf(r.lines, "cap-hit rate");
    assert(cap?.includes("30%"), `cap-hit 30%: ${cap}`);
    assert(cap.includes("above 10% over at least 10 builds"), `cap-hit threshold: ${cap}`);
    const passes = lineOf(r.lines, "passes per build");
    assert(
      passes?.includes("median 2") && passes.includes("90th percentile 5") && passes.includes("maximum 5"),
      `passes per build: ${passes}`,
    );
    const present = r.lines.findIndex((l) => l.startsWith("passes per story") || l.startsWith("over the money line"));
    const idx = (s: string) => r.lines.findIndex((l) => l.startsWith(s));
    assert(present >= 0 && idx("arbiter") >= 0, `present lines exist: ${r.out}`);
    for (const s of ["first-pass success", "cap-hit rate", "passes per build"]) {
      assert(idx(s) > idx("passes per story"), `${s} comes after the present lines: ${r.out}`);
      assert(idx(s) > idx("over the money line") && idx(s) > idx("main line red") && idx(s) > idx("arbiter"), `${s} after present: ${r.out}`);
    }
  } finally {
    p.done();
  }
});
