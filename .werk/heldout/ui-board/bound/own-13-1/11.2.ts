// ui-board/11 step 11.2: fewer than 10 builds gives "not enough data" on the cap-hit line.
import { assert, check, green, lineOf, measures, red, withBuilds, type Build } from "./measures-lib";

check("11.2", async () => {
  const capped = (): Build => ({ passes: Array.from({ length: 5 }, () => red("unit")), ended: "capped" });
  const ok = (): Build => ({ passes: [green()], ended: "green" });
  const p = withBuilds([capped(), capped(), ok(), ok(), ok(), ok()]);
  try {
    const r = measures(p);
    assert(r.code === 0, `exit ${r.code}: ${r.out} ${r.err}`);
    const cap = lineOf(r.lines, "cap-hit rate");
    assert(cap?.includes("not enough data"), `not enough data: ${cap}`);
    assert(cap.includes("above 10% over at least 10 builds"), `threshold and minimum sample: ${cap}`);
    assert(!/\d+(\.\d+)?%/.test(cap.replace("above 10% over", "")), `no percentage on the line: ${cap}`);
  } finally {
    p.done();
  }
});
