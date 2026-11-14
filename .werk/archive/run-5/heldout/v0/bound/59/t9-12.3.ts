import { titled } from "./t9-d-lib.ts";
import { done, ok, project, run, werk } from "./t9-lib.ts";

const p = project();
titled(p, "charge", "We charge per seat", ["--why", "The invoice lists each seat"], true);
titled(p, "numbers", "Invoice numbers are sequential", [], true);
titled(p, "limits", "Seat limits", ["--body", "The invoice may show the limit"]);
titled(p, "gone", "Gone seat", ["--body", "seat invoice"]);
run(p, ["remove", "gone"]);
run(p, ["accept", "gone", "--actor", "you"]);
run(p, ["add", "spook", "--title", "Seat ghost", "--body", "seat invoice"]);
const ids = (t: string) => t.split("\n").filter(Boolean).map((l) => l.trim().split(/\s+/)[0]);

const all = run(p, ["search"]);
const i = ids(all.out);
ok(i.includes("charge") && i.includes("numbers"), `one line per decided card: ${all.out}`);
ok(/^charge\s+We charge per seat/m.test(all.out), `line shows id and title: ${all.out}`);
ok(!i.includes("gone") && !i.includes("spook") && !i.includes("limits"), `removed, ghost, open not listed: ${all.out}`);

const two = run(p, ["search", "seat", "invoice"]);
const j = ids(two.out);
ok(j.includes("limits") && j.includes("charge"), `both cards with both terms listed: ${two.out}`);
ok(!j.includes("numbers") && !j.includes("gone") && !j.includes("spook"), `one-term, removed, ghost not listed: ${two.out}`);
ok(/^limits\s+open\s+Seat limits/m.test(two.out), `line shows id, status, title: ${two.out}`);
ok(/^charge\s+decided\s+We charge/m.test(two.out), `charge line shows status: ${two.out}`);
const under = run(p, ["search", "SEAT", "--under", "numbers"]);
ok(!ids(under.out).includes("charge"), `charge not listed under numbers: ${under.out}`);
done();
