// ui-board/10 step 10.4: the event check refuses a red pass record with no gate or an unknown gate, leaves the log as it was, and accepts a known gate that then shows on the pass log.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { openBoard } from "../server/board/store";
import { assert, check, project } from "./lib";

check("10.4", async () => {
  const p = project();
  try {
    p.append(
      { type: "ticket_planned", id: "app/1", title: "T" },
      { type: "build_started", build: "b1", id: "app/1", pid: 7, cap: 5, stamp: { commit: "abc" } },
    );
    const store = await openBoard(join(p.dir, ".werk"));
    const text = () => readFileSync(p.boardLog, "utf8");
    const red = { type: "pass_recorded", build: "b1", pass: 1, result: "red", class: "code" };

    const before = text();
    let refused = false;
    try {
      store.write([red]);
    } catch (error) {
      refused = true;
      assert(/gate/.test((error as Error).message), `the refusal names the gate: ${(error as Error).message}`);
    }
    assert(refused, "a red pass with no gate is refused");
    assert(text() === before, "the log did not change after the refusal of a pass with no gate");

    refused = false;
    try {
      store.write([{ ...red, gate: { kind: "luck" } }]);
    } catch {
      refused = true;
    }
    assert(refused, "a red pass with an unknown gate is refused");
    assert(text() === before, "the log did not change after the refusal of an unknown gate");

    store.write([{ ...red, gate: { kind: "check", name: "lint" } }]);
    assert(text() !== before, "a known gate is accepted");
    const folded = store.read();
    assert(folded.setAside.length === 0, `nothing set aside: ${JSON.stringify(folded.setAside)}`);
    const log = folded.board.passLog ?? [];
    assert(log.length === 1, `one pass on the pass log: ${JSON.stringify(log)}`);
    assert(log[0]?.gate?.kind === "check" && (log[0].gate as any).name === "lint", `the pass log shows its gate: ${JSON.stringify(log[0])}`);
  } finally {
    p.done();
  }
});
