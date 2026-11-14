import { bareRepo, done, ok, werk } from "./t9-lib.ts";
import { readFileSync } from "node:fs";

const p = bareRepo();
const i = werk(p, ["init"]);
ok(i.code === 0, `init exits 0: ${i.all}`);
const w = werk(p, ["show"]);
ok(w.code === 0 && /card what\s+\[decided\]/.test(w.out), `show prints what, decided: ${w.all}`);
const h = werk(p, ["show", "how"]);
ok(h.code === 0 && /card how\s+\[decided\]/.test(h.out), `show how prints how, decided: ${h.all}`);
const ids = readFileSync(p.log, "utf8").trim().split("\n").map((l) => JSON.parse(l).id);
ok(ids.length === 2 && ids.includes("what") && ids.includes("how"), `no other card in the map: ${ids}`);
ok(!/card (?!what\b|how\b)\S+/.test(w.out + h.out), "no other card is shown");
done();
