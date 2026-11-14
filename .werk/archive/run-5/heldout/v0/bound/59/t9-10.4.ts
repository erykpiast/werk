import { done, ok, project, run } from "./t9-lib.ts";
import { shown } from "./t9c-lib.ts";
const p = project();
run(p, ["add", "p", "--title", "P", "--why", "Because", "--body", "Charge per seat."]);
run(p, ["accept", "p", "--actor", "you"]);
// The other block ("Charge per seat.") is covered by a removed op; the elaborated op quotes no real block.
const ops = [{ tag: "removed", old: "Charge per seat." }, { tag: "elaborated", old: "Charge per user.", new: "Charge per active seat." }];
run(p, ["propose", "p", "--ops", JSON.stringify(ops), "--sentence", "Reword."]);
const s = shown(p, "p");
ok(s.includes("[-Charge per seat.-]"), `real block shown as removed: ${s}`);
ok(s.includes("{+Charge per active seat.+}"), "new text shown as added");
ok(!s.split("\n").some((l) => l.includes("[-") && l.includes("{+")), "the new text is not an elaboration of a real block");
done();
