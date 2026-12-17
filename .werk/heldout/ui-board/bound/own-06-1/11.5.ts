// ui-board/11 step 11.5: a misspelled measures command is unknown and prints no measure.
import { assert, check, green, measures, withBuilds } from "./measures-lib";

check("11.5", async () => {
  const p = withBuilds([{ passes: [green()], ended: "green" }]);
  try {
    const r = measures(p, "measurez");
    const all = `${r.out}\n${r.err}`;
    assert(r.code !== 0, `a non-zero exit: ${r.code}`);
    assert(/unknown/i.test(all), `a message that the command is unknown: ${all}`);
    assert(!/first-pass|cap-hit|fails by cause/.test(all), `no measure printed: ${all}`);
  } finally {
    p.done();
  }
});
